// SEO / Google Search Console 準備：meta、robots.txt、sitemap.xml。
import { describe, expect, it } from 'vitest';
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { dirname, join } from 'node:path';
// @ts-ignore
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

describe('SEO 準備', () => {
  const html = readSrc('../../../index.html');
  it('index.html 有中文 title/description/keywords/og/twitter meta', () => {
    expect(html).toContain('<title>三國戰棋｜免費線上策略沙盤對戰</title>');
    expect(html).toContain('name="description"');
    expect(html).toContain('92 位三國武將');
    expect(html).toContain('name="keywords"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain('name="twitter:card"');
    expect(html).toContain('rel="canonical" href="https://hsiaoyujui114-code.github.io/sanguo-tactics/"');
  });
  it('沒有假造 Search Console 驗證碼', () => {
    expect(html).not.toContain('google-site-verification');
  });
  it('robots.txt 允許抓取並指向 sitemap', () => {
    const robots = readSrc('../../../public/robots.txt');
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).toContain('Sitemap: https://hsiaoyujui114-code.github.io/sanguo-tactics/sitemap.xml');
  });
  it('sitemap.xml 有首頁網址', () => {
    const sitemap = readSrc('../../../public/sitemap.xml');
    expect(sitemap).toContain('<loc>https://hsiaoyujui114-code.github.io/sanguo-tactics/</loc>');
  });
});
