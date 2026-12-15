// 第十一輪：排行榜（本機＋雲端介面）。
//
// 本機排行榜存在 localStorage（sanguo_leaderboard_v1），離線也能用。
// 雲端排行榜走 cloudSave.ts 同一套 Firebase 接線，寫進 Firestore 的
// leaderboard 集合；cloud-config 還是 null（等 Alan 設定）時誠實回
// { ok:false, reason:'尚未設定雲端…' }，絕不假裝已上傳／已讀到雲端名次。

import { ensureCloudSignedIn, getCloudFirestore, isCloudConfigured } from './cloudSave';

export interface LeaderboardEntry {
  name: string;
  faction: string;
  score: number;
  cities: number;
  turns: number;
  /** ISO 日期字串。 */
  date: string;
}

const LEADERBOARD_KEY = 'sanguo_leaderboard_v1';
/** 本機實際保留的筆數（顯示預設取前 20）。 */
const MAX_STORED = 100;
export const LEADERBOARD_TOP = 20;

const CLOUD_NOT_CONFIGURED_REASON =
  '尚未設定雲端排行榜，目前只有本機排行榜。請先照 FIREBASE_SETUP.md 完成 Firebase 設定。';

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

// ---------- 雲端排行榜（Firebase，未設定時誠實回報） ----------

export interface CloudLeaderboardResult {
  ok: boolean;
  reason: string;
  entries?: LeaderboardEntry[];
}

/**
 * 把成績送上雲端排行榜（Firestore leaderboard 集合）。
 * 需要先 Google 登入（走 cloudSave 的 ensureCloudSignedIn）；
 * 文件帶 uid，安全規則只允許本人寫自己的成績（見 FIREBASE_SETUP.md）。
 */
export async function submitCloudScore(
  entry: Partial<LeaderboardEntry>,
): Promise<CloudLeaderboardResult> {
  if (!isCloudConfigured()) return { ok: false, reason: CLOUD_NOT_CONFIGURED_REASON };
  const clean = sanitizeLeaderboardEntry(entry);
  const signed = await ensureCloudSignedIn();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) {
    return { ok: false, reason: signed.reason };
  }
  try {
    const fs = signed.fs;
    await fs.addDoc(fs.collection(signed.db, 'leaderboard'), {
      ...clean,
      uid: signed.uid,
      createdAt: fs.serverTimestamp(),
    });
    return { ok: true, reason: '已送上雲端排行榜。' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: `雲端排行榜上傳失敗：${message}` };
  }
}

/** 讀雲端排行榜前 limit 名（預設 20）。未設定時誠實回 ok:false＋空清單。 */
export async function listCloudScores(
  limit: number = LEADERBOARD_TOP,
): Promise<CloudLeaderboardResult> {
  if (!isCloudConfigured()) {
    return { ok: false, reason: CLOUD_NOT_CONFIGURED_REASON, entries: [] };
  }
  const n = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : LEADERBOARD_TOP;
  const cloud = await getCloudFirestore();
  if (!cloud.ok || !cloud.db || !cloud.fs) {
    return { ok: false, reason: cloud.reason, entries: [] };
  }
  try {
    const fs = cloud.fs;
    const q = fs.query(
      fs.collection(cloud.db, 'leaderboard'),
      fs.orderBy('score', 'desc'),
      fs.limit(n),
    );
    const snap = await fs.getDocs(q);
    const entries: LeaderboardEntry[] = [];
    snap.forEach((docSnap: { data: () => unknown }) => {
      const data = docSnap.data();
      if (data && typeof data === 'object') {
        entries.push(sanitizeLeaderboardEntry(data as Partial<LeaderboardEntry>));
      }
    });
    return { ok: true, reason: '已讀取雲端排行榜。', entries: sortLeaderboard(entries).slice(0, n) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: `雲端排行榜讀取失敗：${message}`, entries: [] };
  }
}
