// 第十一輪：排行榜（本機＋雲端介面）。
//
// 本機排行榜存在 localStorage（sanguo_leaderboard_v1），離線也能用。
// 全玩家排行榜走 Cloudflare Worker + D1（cloudflareLeaderboard.ts，已上線）；
// 連不上時誠實回 ok:false，絕不假裝已上傳／已讀到名次。

import { validateScoreSubmission } from './round18';
import { cfListScores, cfSubmitScore } from './cloudflareLeaderboard';

export interface LeaderboardEntry {
  name: string;
  faction: string;
  score: number;
  cities: number;
  turns: number;
  /** ISO 日期字串。 */
  date: string;
  mode?: string;
}

export function leaderboardModeLabel(mode?: string): string {
  return ({ quick1v1: '快速對戰 1對1（每邊3將）', quick2v2: '快速對戰 2對2（每邊4將）', general: '主線統一', campaign: '名戰役跳關' } as Record<string,string>)[mode || ''] || mode || '主線統一';
}
const LEADERBOARD_KEY = 'sanguo_leaderboard_v1';
/** 本機實際保留的筆數（顯示預設取前 20）。 */
const MAX_STORED = 100;
export const LEADERBOARD_TOP = 20;



// localStorage 不可用（無痕模式擋掉、Node 測試沒 stub…）時的記憶體後備，
// 讓函式行為一致、不拋錯；重新整理後就會消失，這點不假裝。
let memoryFallback: LeaderboardEntry[] | null = null;

// ---------- 純函式（可單元測試） ----------

function cleanNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/** 把外部輸入整理成合法的排行榜紀錄（缺欄位給預設值、數字夾到非負整數）。 */
export function sanitizeLeaderboardEntry(
  input: Partial<LeaderboardEntry> | null | undefined,
  now: Date = new Date(),
): LeaderboardEntry {
  const name = String(input?.name ?? '').trim().slice(0, 24) || '無名玩家';
  const faction = String(input?.faction ?? '').trim().slice(0, 24) || 'neutral';
  const date =
    typeof input?.date === 'string' && input.date && !Number.isNaN(Date.parse(input.date))
      ? input.date
      : now.toISOString();
  return {
    name,
    faction,
    score: cleanNumber(input?.score),
    cities: cleanNumber(input?.cities),
    turns: cleanNumber(input?.turns),
    date,
    mode: String(input?.mode ?? '').slice(0, 24) || undefined,
  };
}

/** 分數高到低排序；同分時日期早的在前（先達到的人排前面）。不改動原陣列。 */
export function sortLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Date.parse(a.date) - Date.parse(b.date);
  });
}

// ---------- 本機排行榜 ----------

function readStored(): LeaderboardEntry[] {
  try {
    if (typeof localStorage === 'undefined') return memoryFallback ? [...memoryFallback] : [];
    const raw = localStorage.getItem(LEADERBOARD_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortLeaderboard(
      parsed
        .filter((e): e is Partial<LeaderboardEntry> => !!e && typeof e === 'object')
        .map((e) => sanitizeLeaderboardEntry(e)),
    ).slice(0, MAX_STORED);
  } catch {
    return memoryFallback ? [...memoryFallback] : [];
  }
}

function writeStored(entries: LeaderboardEntry[]): void {
  const trimmed = entries.slice(0, MAX_STORED);
  try {
    if (typeof localStorage === 'undefined') {
      memoryFallback = trimmed;
      return;
    }
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(trimmed));
  } catch {
    memoryFallback = trimmed;
  }
}

/** 本機排行榜前 limit 名（預設 20），分數高到低。 */
export function listLocalScores(limit: number = LEADERBOARD_TOP): LeaderboardEntry[] {
  const n = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : LEADERBOARD_TOP;
  return readStored().slice(0, n);
}

/**
 * 加入一筆本機成績。回傳這筆的實際名次（1 起算，依排序後位置；
 * 超出保留上限被擠掉時 rank 為 -1）與目前前 20 名。
 */
export function addLocalScore(entry: Partial<LeaderboardEntry>): {
  rank: number;
  entries: LeaderboardEntry[];
} {
  const clean = sanitizeLeaderboardEntry(entry);
  const sorted = sortLeaderboard([...readStored(), clean]);
  writeStored(sorted);
  const idx = sorted.indexOf(clean);
  return {
    rank: idx >= 0 && idx < MAX_STORED ? idx + 1 : -1,
    entries: sorted.slice(0, LEADERBOARD_TOP),
  };
}

/**
 * 這個分數在本機排行榜會排第幾名（1 起算）。
 * 同分視為同名次：只數分數嚴格大於它的紀錄。
 */
export function rankOf(score: number): number {
  const s = cleanNumber(score);
  return readStored().filter((e) => e.score > s).length + 1;
}

/** 清空本機排行榜（測試／玩家想重來時用）。 */
export function clearLocalScores(): void {
  memoryFallback = null;
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LEADERBOARD_KEY);
  } catch {
    // 忽略
  }
}

// ---------- 全玩家排行榜（Cloudflare Worker + D1，已上線） ----------

export interface CloudLeaderboardResult {
  ok: boolean;
  reason: string;
  entries?: LeaderboardEntry[];
  playerCount?: number;
  rank?: number;
}

/** 把成績送上全玩家排行榜（Cloudflare）。每位玩家每種模式只留最高分。 */
export async function submitCloudScore(
  entry: Partial<LeaderboardEntry>,
): Promise<CloudLeaderboardResult> {
  const clean = sanitizeLeaderboardEntry(entry);
  const check = validateScoreSubmission({ score: entry.score, turns: entry.turns, mode: entry.mode ?? 'general', name: entry.name });
  if (!check.ok) return { ok: false, reason: check.reason };
  const res = await cfSubmitScore({ ...clean, mode: clean.mode || 'general' });
  return { ok: res.ok, reason: res.reason, playerCount: res.playerCount, rank: res.rank };
}

/** 讀全玩家排行榜前 limit 名（Cloudflare，可指定模式）。 */
export async function listCloudScores(
  limit: number = LEADERBOARD_TOP,
  mode?: string,
): Promise<CloudLeaderboardResult> {
  const n = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : LEADERBOARD_TOP;
  const res = await cfListScores(n, mode);
  return {
    ok: res.ok,
    reason: res.reason,
    entries: (res.entries || []).map((e: any) => sanitizeLeaderboardEntry(e)),
    playerCount: res.playerCount,
  };
}

/** 快速遊玩結算送分（Cloudflare，quick1v1/quick2v2 分開榜、只留最高分）。 */
export async function submitQuickPlayScore(
  entry: Partial<LeaderboardEntry> & { mode: string },
): Promise<CloudLeaderboardResult> {
  return submitCloudScore(entry);
}
