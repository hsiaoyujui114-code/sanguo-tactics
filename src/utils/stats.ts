// 第四輪：戰績統計＋戰報／回放（本機 localStorage 持久化）。
// 原本勝場、殲敵總數只在當局內，戰鬥記錄也只有文字 log；
// 現在每局結算記一筆生涯戰績，每場戰鬥記一筆戰報（可匯出 JSON 分享、回看）。

import type { FactionId, GameMode } from '../types/game';

export interface CareerStats {
  gamesPlayed: number;
  wins: number;
  losses: number;
  // 第八輪：每場戰鬥即時累計（舊版只在整局結束才記，打完攻城戰績還是全 0）
  battlesPlayed: number;
  battleWins: number;
  battleLosses: number;
  totalKills: number;
  totalSiegesWon: number;
  totalDuelsWon: number;
  bestScore: number;
  lastPlayedAt: number;
}

export interface BattleReport {
  id: string;
  at: number;
  mode: GameMode;
  nodeName: string;
  attackerFaction: FactionId;
  defenderFaction: FactionId;
  winner: 'attacker' | 'defender' | 'draw';
  attackerLosses: number;
  defenderLosses: number;
  capturedGeneralIds: string[];
  goldLooted: number;
  logLines: string[];
  replaySteps?: unknown[]; // 第七輪完整回放步驟
}

const STATS_KEY = 'sanguo_stats_v1';
const REPORTS_KEY = 'sanguo_reports_v1';
const MAX_REPORTS = 30;

export const EMPTY_STATS: CareerStats = {
  gamesPlayed: 0,
  wins: 0,
  losses: 0,
  battlesPlayed: 0,
  battleWins: 0,
  battleLosses: 0,
  totalKills: 0,
  totalSiegesWon: 0,
  totalDuelsWon: 0,
  bestScore: 0,
  lastPlayedAt: 0,
};

export function loadStats(): CareerStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { ...EMPTY_STATS };
    return { ...EMPTY_STATS, ...(JSON.parse(raw) as Partial<CareerStats>) };
  } catch {
    return { ...EMPTY_STATS };
  }
}

export function recordGameResult(args: {
  won: boolean;
  kills: number;
  siegesWon: number;
  duelsWon: number;
  score: number;
}): CareerStats {
  const prev = loadStats();
  const next: CareerStats = {
    ...prev,
    gamesPlayed: prev.gamesPlayed + 1,
    wins: prev.wins + (args.won ? 1 : 0),
    losses: prev.losses + (args.won ? 0 : 1),
    // 殲敵／攻城／單挑已由 recordBattleResult 每場累計，這裡不再重複加（避免雙算）
    totalKills: prev.totalKills,
    totalSiegesWon: prev.totalSiegesWon,
    totalDuelsWon: prev.totalDuelsWon,
    bestScore: Math.max(prev.bestScore, args.score),
    lastPlayedAt: Date.now(),
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next));
  } catch {
    // 忽略
  }
  return next;
}

export function clearStats(): void {
  try {
    localStorage.removeItem(STATS_KEY);
    localStorage.removeItem(REPORTS_KEY);
  } catch {
    // 忽略
  }
}

export function listBattleReports(): BattleReport[] {
  try {
    const raw = localStorage.getItem(REPORTS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as BattleReport[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function recordBattleReport(report: BattleReport): BattleReport[] {
  const list = [report, ...listBattleReports()].slice(0, MAX_REPORTS);
  try {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(list));
  } catch {
    // 忽略
  }
  return list;
}

/** 戰報匯出成可下載／分享的 JSON 文字（呼叫端用 Blob 下載）。 */
export function exportReportsJson(): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), reports: listBattleReports() }, null, 2);
}

/** 第八輪：每場玩家參戰的戰鬥結束立刻累計戰績（勝敗／殲敵／攻城／單挑）。 */
export function recordBattleResult(args: {
  won: boolean;
  draw: boolean;
  kills: number;
  siegeWon: boolean;
  duelsWon: number;
}): CareerStats {
  const prev = loadStats();
  const next: CareerStats = {
    ...prev,
    battlesPlayed: (prev.battlesPlayed ?? 0) + 1,
    battleWins: (prev.battleWins ?? 0) + (args.won && !args.draw ? 1 : 0),
    battleLosses: (prev.battleLosses ?? 0) + (!args.won && !args.draw ? 1 : 0),
    totalKills: prev.totalKills + Math.max(0, args.kills),
    totalSiegesWon: prev.totalSiegesWon + (args.siegeWon ? 1 : 0),
    totalDuelsWon: prev.totalDuelsWon + Math.max(0, args.duelsWon),
    lastPlayedAt: Date.now(),
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next));
  } catch {
    // 忽略
  }
  return next;
}
