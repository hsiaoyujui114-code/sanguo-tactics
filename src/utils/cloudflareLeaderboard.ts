// 第二十輪：排行榜＋玩家計數＋對局記錄改走 Cloudflare Worker + D1（已上線）。
// Firebase 接線保留備用（連線對戰仍等 Firebase），排行榜不再等它。
// 玩家身分：瀏覽器產生的匿名編號固定存 localStorage，同編號只算一位玩家；
// 換裝置／清快取會變新玩家，這點不假裝是帳號。

export const CLOUDFLARE_API_BASE =
  'https://sanguo-tactics-leaderboard.hsiaoyujui114.workers.dev';

const PLAYER_ID_KEY = 'sanguo_player_id_v1';
let memoryPlayerId: string | null = null;

export function getPlayerId(): string {
  if (memoryPlayerId) return memoryPlayerId;
  try {
    const existing = typeof localStorage !== 'undefined' ? localStorage.getItem(PLAYER_ID_KEY) : null;
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) { memoryPlayerId = existing; return existing; }
    const id =
      'p-' +
      (typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
    memoryPlayerId = id;
    if (typeof localStorage !== 'undefined') localStorage.setItem(PLAYER_ID_KEY, id);
    return id;
  } catch {
    if (!memoryPlayerId) memoryPlayerId = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    return memoryPlayerId;
  }
}

async function api(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(`${CLOUDFLARE_API_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `Cloudflare 後台回應 ${res.status}`);
  }
  return data;
}

export interface CfResult {
  ok: boolean;
  reason: string;
  playerCount?: number;
  rank?: number;
  entries?: any[];
  records?: any[];
  summary?: { games: number; wins: number; losses: number; draws: number; bestScore: number };
}

export async function cfRegisterPlayer(name?: string): Promise<CfResult> {
  try {
    const data = await api('/api/players', {
      method: 'POST',
      body: JSON.stringify({ playerId: getPlayerId(), name: name || '無名玩家' }),
    });
    return {
      ok: true,
      reason: data.isNew ? '已登記為新玩家（Cloudflare）。' : '已登記（同編號不重複計數）。',
      playerCount: data.playerCount,
    };
  } catch (err) {
    return { ok: false, reason: `玩家計數連不上 Cloudflare：${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function cfPlayerCount(): Promise<CfResult> {
  try {
    const data = await api('/api/players/count');
    return { ok: true, reason: '已讀取玩家總數（Cloudflare）。', playerCount: data.playerCount };
  } catch (err) {
    return { ok: false, reason: `讀不到玩家總數：${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function cfSubmitScore(entry: {
  name?: string; faction?: string; score?: number; cities?: number; turns?: number; mode?: string;
}): Promise<CfResult> {
  try {
    const data = await api('/api/scores', {
      method: 'POST',
      body: JSON.stringify({ playerId: getPlayerId(), ...entry, mode: entry.mode || 'general' }),
    });
    return {
      ok: true,
      reason: data.updated
        ? `已送上全玩家排行榜（${entry.score} 分，目前第 ${data.rank} 名）。`
        : `雲端已有更高分 ${data.bestScore}，這次不覆蓋（目前第 ${data.rank} 名）。`,
      playerCount: data.playerCount,
      rank: data.rank,
    };
  } catch (err) {
    return { ok: false, reason: `排行榜送分失敗：${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function cfListScores(limit = 20, mode?: string): Promise<CfResult> {
  try {
    const q = mode ? `?mode=${encodeURIComponent(mode)}&limit=${limit}` : `?limit=${limit}`;
    const data = await api(`/api/scores${q}`);
    return { ok: true, reason: '已讀取全玩家排行榜（Cloudflare）。', entries: data.entries || [], playerCount: data.playerCount };
  } catch (err) {
    return { ok: false, reason: `讀不到全玩家排行榜：${err instanceof Error ? err.message : String(err)}`, entries: [] };
  }
}

export async function cfAddRecord(record: {
  name?: string; mode?: string; result: 'win' | 'lose' | 'draw'; score?: number; turns?: number; detail?: string;
}): Promise<CfResult> {
  try {
    await api('/api/records', {
      method: 'POST',
      body: JSON.stringify({ playerId: getPlayerId(), ...record, mode: record.mode || 'general' }),
    });
    return { ok: true, reason: '對局記錄已存上雲端（Cloudflare）。' };
  } catch (err) {
    return { ok: false, reason: `對局記錄上傳失敗：${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function cfListRecords(limit = 20): Promise<CfResult> {
  try {
    const data = await api(`/api/records?playerId=${encodeURIComponent(getPlayerId())}&limit=${limit}`);
    return { ok: true, reason: '已讀取雲端對局記錄。', records: data.records || [], summary: data.summary };
  } catch (err) {
    return { ok: false, reason: `讀不到雲端對局記錄：${err instanceof Error ? err.message : String(err)}`, records: [] };
  }
}
