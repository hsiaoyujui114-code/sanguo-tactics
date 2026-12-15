// 第四輪：戰略層 AI 決策（快速遊戲＋大亂鬥共用，純函數、可單元測試）。
// 舊寫法：快速每回合 40% 機率、隨機挑出發城、只打中立城或第一個鄰居；
// 大亂鬥每 22 秒全場只出一支隨機 1500 民兵。結果 AI 看起來像不會動。
// 新寫法：每個 AI 勢力每回合／每輪都評估一次，挑分數最高的目標，
// 目標分數看「最近／最弱優先」：中立弱城 > 玩家弱城 > 其他 AI 城，
// 守軍太強就不要去送死，沒目標就把兵調去增援自己最弱的城。

import { UNIT_MAP } from '../data/units';
import type { Difficulty, FactionId, General, MapNode } from '../types/game';
import { adjustAiScore } from './round7';

export function garrisonTotal(node: MapNode): number {
  return Object.values(node.garrisonTroops || {}).reduce((s, v) => s + v, 0);
}

export function nodeStrength(node: MapNode): number {
  // 守軍總數＋城防（城門／城牆）折算，攻城時要打穿的量
  return garrisonTotal(node) + Math.round((node.gateHp + node.wallHp) / 20);
}

export interface AiTargetScore {
  fromId: string;
  toId: string;
  score: number;
  reason: string;
}

/** 單一目標的分數：越高越值得打。<= 0 表示不值得打。 */
export function scoreAiTarget(
  from: MapNode,
  target: MapNode,
  opts: {
    aiFaction: FactionId;
    playerFaction: FactionId;
    allowAttackPlayer: boolean;
    attackerTroops: number;
  }
): number {
  const garrison = garrisonTotal(target);
  const strength = nodeStrength(target);
  const tierBonus =
    target.tier === 'famous' ? 40 : target.tier === 'capital' ? 30 : target.tier === 'medium' ? 10 : 0;
  // 守軍比我方出兵多 1.5 倍以上：去就是送死，不打
  if (strength > opts.attackerTroops * 1.5) return -100;
  if (target.owner === 'neutral') {
    // 中立城：越弱越優先拿，名城／大城加分（第五輪：兵力已 ×10，分母跟著 ×10）
    return 100 - garrison / 200 + tierBonus;
  }
  if (target.owner === opts.playerFaction) {
    if (!opts.allowAttackPlayer) return -100;
    // 玩家城：弱城優先打，名城／皇城值得冒險
    return 80 - garrison / 150 + tierBonus + (target.isCapitalTarget ? 20 : 0);
  }
  // 其他 AI 的城：順手牽羊，只打明顯弱的
  return 40 - garrison / 200 + tierBonus;
}

export function pickBestAiGeneral(generals: General[], faction: FactionId): General | undefined {
  return generals
    .filter((g) => g.faction === faction && !g.capturedBy && g.stamina > 0 && g.restTurns <= 0)
    .sort((a, b) => b.stats.wu + b.stats.tong - (a.stats.wu + a.stats.tong))[0];
}

/** 第六輪：AI 攻城也可以帶多位武將——按武＋統取前 N 名（排除體力歸零、休養、被俘）。 */
export function pickBestAiGenerals(generals: General[], faction: FactionId, count: number): General[] {
  return generals
    .filter((g) => g.faction === faction && !g.capturedBy && g.stamina > 0 && g.restTurns <= 0)
    .sort((a, b) => b.stats.wu + b.stats.tong - (a.stats.wu + a.stats.tong))
    .slice(0, Math.max(1, count));
}

/**
 * 第六輪：圍攻面數——同一座目標城，同時有幾個「不同出發城」的同勢力行軍正在路上
 * （含這次要出發的 originId）。1 = 單面進攻，2+ = 圍攻。同一出發城派再多武將也只算一面。
 */
export function encirclementSidesFor(
  marches: { fromNodeId: string; toNodeId: string; owner: FactionId }[],
  targetId: string,
  owner: FactionId,
  originId: string
): number {
  const origins = new Set<string>([originId]);
  for (const m of marches) {
    if (m.toNodeId === targetId && m.owner === owner) origins.add(m.fromNodeId);
  }
  return Math.min(4, origins.size);
}

/** 快速遊戲沒有行軍時間：圍攻面數看目標城周邊有幾座同勢力友城（出發城＋鄰接友城）。 */
export function quickEncirclementSides(
  nodes: MapNode[],
  targetId: string,
  attackerFaction: FactionId,
  originId: string
): number {
  const target = nodes.find((n) => n.id === targetId);
  if (!target) return 1;
  // 第十三輪：可從主城經我方城池遠征，出發城不相鄰時不另算一面，
  // 圍攻面數只看目標周邊有幾座同勢力友城（相鄰出發時結果與舊版相同）。
  void originId;
  const sides = new Set<string>();
  for (const nbId of target.neighbors) {
    const nb = nodes.find((n) => n.id === nbId);
    if (nb && nb.owner === attackerFaction) sides.add(nb.id);
  }
  return Math.max(1, Math.min(4, sides.size));
}

/** 出發城守軍裡兵最多的可攻擊兵種（補給單位不算）。 */
export function pickAiUnitId(node: MapNode): string {
  let best = 't1_militia';
  let bestCnt = -1;
  for (const [uid, cnt] of Object.entries(node.garrisonTroops || {})) {
    const def = UNIT_MAP[uid];
    if (!def || def.noAttack || def.isSupply) continue;
    if (cnt > bestCnt) {
      bestCnt = cnt;
      best = uid;
    }
  }
  return best;
}

/**
 * 為某個 AI 勢力挑一次行軍：遍歷它所有城的鄰居，取分數最高的目標。
 * 回傳 null 表示沒有值得打的目標（呼叫端改做增援）。
 */
export function chooseAiMarch(args: {
  nodes: MapNode[];
  generals: General[];
  aiFaction: FactionId;
  playerFaction: FactionId;
  allowAttackPlayer: boolean;
  difficulty?: Difficulty; // 第七輪
}): AiTargetScore | null {
  const { nodes, aiFaction } = args;
  const fromNodes = nodes.filter((n) => n.owner === aiFaction);
  if (fromNodes.length === 0) return null;
  let best: AiTargetScore | null = null;
  for (const from of fromNodes) {
    const attackerTroops = Math.max(5000, garrisonTotal(from));
    for (const nbId of from.neighbors) {
      const target = nodes.find((n) => n.id === nbId);
      if (!target || target.owner === aiFaction) continue;
      const rawScore = scoreAiTarget(from, target, {
        aiFaction,
        playerFaction: args.playerFaction,
        allowAttackPlayer: args.allowAttackPlayer,
        attackerTroops,
      });
      const score = rawScore <= -100 ? rawScore : adjustAiScore(rawScore, args.difficulty, {
        targetOwner: target.owner,
        playerFaction: args.playerFaction,
        isSupplyCity: target.tier === 'capital' || target.tier === 'famous' || (target.buildings?.farm ?? 0) > 0,
        targetGarrison: garrisonTotal(target),
      });
      if (score <= 0) continue;
      if (!best || score > best.score) {
        best = {
          fromId: from.id,
          toId: target.id,
          score,
          reason:
            target.owner === 'neutral'
              ? `中立弱城（守軍 ${garrisonTotal(target)}）`
              : target.owner === args.playerFaction
              ? `玩家弱城（守軍 ${garrisonTotal(target)}）`
              : `敵方弱城（守軍 ${garrisonTotal(target)}）`,
        };
      }
    }
  }
  return best;
}

/** 沒目標可打時：最強的己方城調兵增援最弱的己方城（相鄰才調）。 */
export function chooseAiReinforce(args: {
  nodes: MapNode[];
  aiFaction: FactionId;
}): { fromId: string; toId: string; unitId: string; troops: number } | null {
  const owned = args.nodes.filter((n) => n.owner === args.aiFaction);
  if (owned.length < 2) return null;
  const weakest = [...owned].sort((a, b) => garrisonTotal(a) - garrisonTotal(b))[0];
  const donors = owned
    .filter((n) => n.id !== weakest.id && n.neighbors.includes(weakest.id))
    .sort((a, b) => garrisonTotal(b) - garrisonTotal(a));
  const donor = donors[0];
  if (!donor || garrisonTotal(donor) < 15000) return null;
  const unitId = pickAiUnitId(donor);
  const available = donor.garrisonTroops[unitId] || 0;
  if (available < 8000) return null;
  return { fromId: donor.id, toId: weakest.id, unitId, troops: Math.min(10000, Math.floor(available / 2)) };
}

/** 戰鬥內：挑射程內最弱的敵軍（兵最少，其次士氣最低、最近）。 */
export function pickWeakestEnemy<T extends { troops: number; morale: number; x: number; y: number }>(
  enemies: T[],
  fromX: number,
  fromY: number
): T | undefined {
  return [...enemies].sort(
    (a, b) =>
      a.troops - b.troops ||
      a.morale - b.morale ||
      Math.abs(a.x - fromX) + Math.abs(a.y - fromY) - (Math.abs(b.x - fromX) + Math.abs(b.y - fromY))
  )[0];
}
