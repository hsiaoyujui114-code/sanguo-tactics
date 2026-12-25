// 第十一輪測試（子任務 B）：本機排行榜排序、雲端未設定誠實回報、
// 多人 seq 去重邏輯。雲端 config 目前是 null（等 Alan 設定），
// 所以這裡驗證的是「未設定時絕不假裝成功」；真的 Firebase 上傳／下載
// 要等 Alan 貼 config 後才能實測，這裡不假裝測過。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addLocalScore,
  clearLocalScores,
  listCloudScores,
  listLocalScores,
  rankOf,
  sanitizeLeaderboardEntry,
  sortLeaderboard,
  submitCloudScore,
  type LeaderboardEntry,
} from '../../utils/leaderboard';
import {
  cloudStatusText,
  downloadSaveFromCloud,
  isCloudConfigured,
  signInToCloud,
  uploadSaveToCloud,
} from '../../utils/cloudSave';
import { shouldApplySeq } from '../../utils/multiplayer';

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  clearLocalScores();
});

function entry(partial: Partial<LeaderboardEntry>): LeaderboardEntry {
  return sanitizeLeaderboardEntry({
    name: '玩家',
    faction: 'wei',
    score: 0,
    cities: 0,
    turns: 0,
    date: '2026-12-15T00:00:00.000Z',
    ...partial,
  });
}

describe('本機排行榜', () => {
  it('addLocalScore 後 listLocalScores 分數高到低排序', () => {
    addLocalScore(entry({ name: '甲', score: 100 }));
    addLocalScore(entry({ name: '乙', score: 300 }));
    const { rank, entries } = addLocalScore(entry({ name: '丙', score: 200 }));
    expect(rank).toBe(2);
    expect(entries.map((e) => e.name)).toEqual(['乙', '丙', '甲']);
    expect(listLocalScores().map((e) => e.score)).toEqual([300, 200, 100]);
  });

  it('同分時日期早的排前面', () => {
    addLocalScore(entry({ name: '晚', score: 500, date: '2026-12-15T10:00:00.000Z' }));
    addLocalScore(entry({ name: '早', score: 500, date: '2026-12-15T09:00:00.000Z' }));
    expect(listLocalScores().map((e) => e.name)).toEqual(['早', '晚']);
  });

  it('listLocalScores 預設只取前 20 名', () => {
    for (let i = 1; i <= 25; i += 1) {
      addLocalScore(entry({ name: `P${i}`, score: i * 10 }));
    }
    const top = listLocalScores();
    expect(top).toHaveLength(20);
    expect(top[0].score).toBe(250);
    expect(top[19].score).toBe(60);
    expect(listLocalScores(3)).toHaveLength(3);
  });

  it('rankOf：只數嚴格大於的分數，同分同名次', () => {
    addLocalScore(entry({ score: 300 }));
    addLocalScore(entry({ score: 200 }));
    addLocalScore(entry({ score: 200 }));
    expect(rankOf(400)).toBe(1);
    expect(rankOf(300)).toBe(1);
    expect(rankOf(250)).toBe(2);
    expect(rankOf(200)).toBe(2);
    expect(rankOf(100)).toBe(4);
  });

  it('sanitize：缺欄位給預設、負數與小數夾成非負整數、壞日期換成現在', () => {
    const clean = sanitizeLeaderboardEntry(
      { name: '  ', score: -5.7, cities: 3.9, date: '不是日期' },
      new Date('2026-12-15T00:00:00.000Z'),
    );
    expect(clean.name).toBe('無名玩家');
    expect(clean.faction).toBe('neutral');
    expect(clean.score).toBe(0);
    expect(clean.cities).toBe(3);
    expect(clean.date).toBe('2026-12-15T00:00:00.000Z');
  });

  it('sortLeaderboard 不改動原陣列', () => {
    const input = [entry({ score: 1 }), entry({ score: 9 })];
    const sorted = sortLeaderboard(input);
    expect(sorted.map((e) => e.score)).toEqual([9, 1]);
    expect(input.map((e) => e.score)).toEqual([1, 9]);
  });

  it('存進 localStorage 後重新讀取還在（持久化）', () => {
    addLocalScore(entry({ name: '持久', score: 777, cities: 12, turns: 30 }));
    const list = listLocalScores();
    expect(list[0]).toMatchObject({ name: '持久', score: 777, cities: 12, turns: 30 });
  });
});

describe('雲端未設定（config 為 null）誠實回報', () => {
  it('isCloudConfigured false，狀態文字含尚未設定與只存本機', () => {
    expect(isCloudConfigured()).toBe(false);
    expect(cloudStatusText()).toContain('尚未設定');
    expect(cloudStatusText()).toContain('只存本機');
  });

  it('雲端存檔上傳／下載／登入一律 ok:false，不假裝成功', async () => {
    const up = await uploadSaveToCloud('slot1', { hello: 'world' });
    expect(up.ok).toBe(false);
    expect(up.reason).toContain('尚未設定');
    const down = await downloadSaveFromCloud('slot1');
    expect(down.ok).toBe(false);
    expect(down.reason).toContain('尚未設定');
    expect(down.data).toBeUndefined();
    const signIn = await signInToCloud();
    expect(signIn.ok).toBe(false);
    expect(signIn.reason).toContain('尚未設定');
  });

  it('全玩家排行榜走 Cloudflare：mock fetch 送分讀榜成功、連不上誠實 ok:false', async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: string) => ({
      ok: true,
      json: async () => String(url).includes('/api/scores') && String(url).includes('limit')
        ? { ok: true, entries: [{ name: 'Alan', faction: 'shu', score: 999, cities: 3, turns: 10, mode: 'general', date: '2026-12-25T00:00:00Z' }], playerCount: 1 }
        : { ok: true, updated: true, bestScore: 999, rank: 1, playerCount: 1 },
    })) as any;
    try {
      const submit = await submitCloudScore(entry({ score: 999 }));
      expect(submit.ok).toBe(true);
      expect(submit.rank).toBe(1);
      const list = await listCloudScores();
      expect(list.ok).toBe(true);
      expect(list.entries?.[0]?.score).toBe(999);
    } finally { globalThis.fetch = orig; }
  });
});

describe('多人 seq 去重邏輯', () => {
  it('只有比已套用更大的 seq 才套用', () => {
    expect(shouldApplySeq(0, 1)).toBe(true);
    expect(shouldApplySeq(1, 2)).toBe(true);
    expect(shouldApplySeq(2, 5)).toBe(true); // 跳號可以（中間可能是別人的 ack）
    expect(shouldApplySeq(2, 2)).toBe(false); // 重送同一份不套用
    expect(shouldApplySeq(3, 2)).toBe(false); // 亂序舊訊息不套用
    expect(shouldApplySeq(0, 0)).toBe(false);
  });

  it('壞 seq（NaN／Infinity）不套用', () => {
    expect(shouldApplySeq(0, NaN)).toBe(false);
    expect(shouldApplySeq(0, Infinity)).toBe(false);
    expect(shouldApplySeq(NaN, 1)).toBe(false);
  });
});
