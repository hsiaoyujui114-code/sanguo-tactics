// 離線回歸測試（2026-12-13 Alan 回報：沒網路不能玩，以前先開好可以）
// 根因：沒有 service worker / manifest，離線只能靠瀏覽器 HTTP 快取，
// JS 變大（74 張頭像 data URL）後快取更容易被清掉，重新整理就開不了。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('離線快取', () => {
  it('sw.js 存在且策略正確：頁面 network-first、assets cache-first、舊快取清除', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain('CACHE_VERSION');
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain("url.pathname.includes('/assets/')");
    expect(sw).toContain('caches.delete');
    expect(sw).toContain('skipWaiting');
    expect(sw).toContain('clients.claim');
  });

  it('manifest 可解析且 scope/start_url 為相對路徑（Pages 子路徑）', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest'));
    expect(manifest.name).toContain('三國戰棋');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons[0].src).toBe('./icon.svg');
  });

  it('index.html 連結 manifest 與圖示，main.tsx 註冊 service worker', () => {
    expect(read('index.html')).toContain('rel="manifest"');
    const main = read('src/main.tsx');
    expect(main).toContain('serviceWorker');
    expect(main).toContain('sw.js');
    expect(main).toContain('import.meta.env.BASE_URL');
  });

  it('單人開局不依賴網路：App 無 fetch，離線連線有明確提示不重連', () => {
    const app = read('src/App.tsx');
    expect(app).not.toContain('fetch(');
    expect(app).toContain('navigator.onLine === false');
    expect(app).toContain('多人連線需要網路');
  });
});
