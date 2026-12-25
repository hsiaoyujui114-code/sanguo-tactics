// 三國戰棋離線快取（2026-12-13 新增）
// 目標：有網路先開一次，之後沒網路重新整理也能進遊戲玩單人。
// 策略：
// - 頁面（index.html）：network-first，有網路永遠拿新版，離線退回快取版，不會卡舊版。
// - 帶 hash 的 assets（JS/CSS）：cache-first，檔名變了就是新檔，舊檔在 activate 時清掉。
// - 背景圖 / manifest / 圖示：stale-while-revalidate，先給快取、背景更新。
// 改版時把 CACHE_VERSION 加一，舊快取會在 activate 時全部刪除。
const CACHE_VERSION = 'sanguo-offline-v14';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon.svg'];
const OPTIONAL = ['./bg/welcome-bg.jpg', './bg/battle-field-bg.jpg', './bg/battle-siege-bg.jpg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // 核心檔案一定要快取成功；背景圖在某些部署位置可能不存在，失敗不擋安裝。
      await cache.addAll(CORE);
      // 第一次載入時頁面還不受 SW 控制，JS/CSS 不會走 fetch 快取，
      // 所以安裝時直接解析 index.html 把帶 hash 的資產一起預先快取，
      // 這樣「有網路開一次」就足夠，之後離線重新整理也能玩。
      try {
        const html = await (await fetch('./index.html')).text();
        const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
        await Promise.allSettled(assets.map((url) => cache.add(url)));
      } catch {
        // 解析失敗就靠 runtime 快取（第二次載入後補齊）
      }
      await Promise.allSettled(OPTIONAL.map((url) => cache.add(url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 外部請求不攔截

  // 頁面導覽：network-first，離線用快取的 index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          const cache = await caches.open(CACHE_VERSION);
          cache.put('./index.html', fresh.clone());
          return fresh;
        } catch {
          const cached = await caches.match('./index.html', { ignoreSearch: true });
          if (cached) return cached;
          throw new Error('offline and no cached index');
        }
      })()
    );
    return;
  }

  const isHashedAsset = url.pathname.includes('/assets/');
  if (isHashedAsset) {
    // cache-first：hash 檔名保證內容不變
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh.ok) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put(request, fresh.clone());
        }
        return fresh;
      })()
    );
    return;
  }

  // 其他同源資源（背景圖、manifest、圖示）：stale-while-revalidate
  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      const network = fetch(request)
        .then(async (fresh) => {
          if (fresh.ok) {
            const cache = await caches.open(CACHE_VERSION);
            cache.put(request, fresh.clone());
          }
          return fresh;
        })
        .catch(() => cached);
      return cached || network;
    })()
  );
});
