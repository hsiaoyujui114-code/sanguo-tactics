// 第二十輪：排行榜＋玩家計數＋對局記錄改走 Cloudflare Worker + D1。
import { afterEach, describe, expect, it } from 'vitest';
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { dirname, join } from 'node:path';
// @ts-ignore
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
import {
  CLOUDFLARE_API_BASE, cfAddRecord, cfListRecords, cfListScores,
  cfPlayerCount, cfRegisterPlayer, cfSubmitScore, getPlayerId,
} from '../../utils/cloudflareLeaderboard';

const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');
const origFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = origFetch; });

function mockFetch(handler: (url: string, init?: any) => any) {
  const calls: { url: string; body?: any }[] = [];
  globalThis.fetch = (async (url: string, init?: any) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : undefined });
    return { ok: true, json: async () => handler(String(url), init) };
  }) as any;
  return calls;
}

describe('第二十輪 Cloudflare 排行榜接線', () => {
  it('API base 是已部署的 Worker，玩家編號固定不變', () => {
    expect(CLOUDFLARE_API_BASE).toBe('https://sanguo-tactics-leaderboard.hsiaoyujui114.workers.dev');
    const id = getPlayerId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(getPlayerId()).toBe(id);
  });

  it('登記計數／送分／讀榜／記錄都打對路徑帶 playerId', async () => {
    const calls = mockFetch((url) => {
      if (url.endsWith('/api/players')) return { ok: true, isNew: false, playerCount: 7 };
      if (url.endsWith('/api/players/count')) return { ok: true, playerCount: 7 };
      if (url.endsWith('/api/scores')) return { ok: true, updated: true, bestScore: 1500, rank: 2, playerCount: 7 };
      if (url.includes('/api/scores?')) return { ok: true, entries: [{ name: 'Alan', score: 1500 }], playerCount: 7 };
      if (url.endsWith('/api/records')) return { ok: true };
      if (url.includes('/api/records?')) return { ok: true, records: [{ mode: 'quick1v1', result: 'win', score: 1500 }], summary: { games: 1, wins: 1, losses: 0, draws: 0, bestScore: 1500 } };
      return { ok: true };
    });
    expect((await cfRegisterPlayer('Alan')).playerCount).toBe(7);
    expect((await cfPlayerCount()).playerCount).toBe(7);
    const submit = await cfSubmitScore({ name: 'Alan', score: 1500, turns: 6, mode: 'quick1v1' });
    expect(submit.ok).toBe(true);
    expect(submit.rank).toBe(2);
    expect((await cfListScores(20, 'quick1v1')).entries).toHaveLength(1);
    expect((await cfAddRecord({ mode: 'quick1v1', result: 'win', score: 1500, turns: 6 })).ok).toBe(true);
    const recs = await cfListRecords();
    expect(recs.summary?.wins).toBe(1);
    for (const c of calls.filter((x) => x.body)) expect(c.body.playerId).toBe(getPlayerId());
  });

  it('連不上誠實 ok:false，不假裝成功', async () => {
    globalThis.fetch = (async () => { throw new Error('network down'); }) as any;
    expect((await cfSubmitScore({ score: 100, mode: 'general' })).ok).toBe(false);
    expect((await cfPlayerCount()).ok).toBe(false);
    expect((await cfListRecords()).records).toEqual([]);
  });

  it('接線：大廳排行榜讀雲端、App 結算送分＋記錄、Worker 原始碼在 cloudflare/', () => {
    const lobby = readSrc('../../components/Lobby.tsx');
    const app = readSrc('../../App.tsx');
    const modal = readSrc('../../components/QuickPlayModal.tsx');
    const worker = readSrc('../../../cloudflare/leaderboard-worker.js');
    expect(lobby).toContain('全玩家排行榜（Cloudflare）');
    expect(lobby).toContain('cfListRecords');
    expect(app).toContain('submitCloudScore');
    expect(app).toContain('cfAddRecord');
    expect(modal).toContain('cfRegisterPlayer');
    expect(modal).toContain('我的雲端記錄');
    expect(worker).toContain('CREATE'.length ? '/api/scores' : '');
    expect(worker).toContain('/api/records');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v13');
  });
});
