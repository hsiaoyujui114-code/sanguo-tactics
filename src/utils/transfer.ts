// 第五輪：武將調度——武將同一時間只能在一個地方。
// 長安→許昌不是瞬移：沿大地圖連線走，每經過一座城要 1 回合（快速遊戲）
// 或 15 秒（大亂鬥）。行軍中的武將不能出征、不能被選去別處打仗。
import type { General, MapNode } from '../types/game';

/** BFS 最短路徑（經過的城池 id，含起點、終點）。不通就回 null。 */
export function findCityPath(nodes: MapNode[], fromId: string, toId: string): string[] | null {
  if (fromId === toId) return [fromId];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const prev = new Map<string, string>();
  const queue = [fromId];
  const seen = new Set([fromId]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const node = nodeMap.get(cur);
    if (!node) continue;
    for (const nb of node.neighbors) {
      if (seen.has(nb)) continue;
      seen.add(nb);
      prev.set(nb, cur);
      if (nb === toId) {
        const path = [toId];
        let p = toId;
        while (prev.has(p)) {
          p = prev.get(p)!;
          path.unshift(p);
        }
        return path;
      }
      queue.push(nb);
    }
  }
  return null;
}

/** 調度要花的回合數＝路徑段數（長安→許昌 3 段＝3 回合）。 */
export function transferTurns(path: string[]): number {
  return Math.max(1, path.length - 1);
}

/** 大亂鬥調度要花的秒數：每段 15 秒。 */
export function transferSeconds(path: string[]): number {
  return transferTurns(path) * 15;
}

export function isGeneralTransferring(g: General): boolean {
  return Boolean(g.transfer);
}

/** 武將現在人在哪：駐守城／行軍中（去哪、還剩多久）。 */
export function generalLocationLabel(
  g: General,
  nodes: MapNode[],
  turn: number,
  nowMs: number,
  mode: 'quick' | 'battle_royale'
): string {
  const nameOf = (id: string | null | undefined) => nodes.find((n) => n.id === id)?.name ?? '？';
  if (g.transfer) {
    const dest = nameOf(g.transfer.toCityId);
    if (mode === 'battle_royale' && g.transfer.arriveAtMs) {
      const sec = Math.max(0, Math.ceil((g.transfer.arriveAtMs - nowMs) / 1000));
      return `行軍中→${dest}（還剩 ${sec} 秒）`;
    }
    const left = Math.max(0, (g.transfer.arriveTurn ?? turn) - turn);
    return `行軍中→${dest}（還剩 ${left} 回合）`;
  }
  if (g.cityId) return `駐守 ${nameOf(g.cityId)}`;
  return '待命（未駐城）';
}

/**
 * 第九輪戰敗撤退：從戰場城出發，沿道路找最近一座該勢力自己的城。
 * 戰敗倖存武將撤到那裡，不再滯留剛被敵軍攻下的城（位置顯示敵城、勾選被停用）。
 * 沒有己城時回 null（待命未駐城），不硬塞進敵城。
 */
export function nearestOwnedCityId(
  nodes: MapNode[],
  fromCityId: string,
  faction: string
): string | null {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  if (!nodeMap.has(fromCityId)) {
    return nodes.find((n) => n.owner === faction)?.id ?? null;
  }
  const queue = [fromCityId];
  const seen = new Set([fromCityId]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const node = nodeMap.get(cur);
    if (!node) continue;
    if (node.owner === faction) return node.id;
    for (const nb of node.neighbors) {
      if (!seen.has(nb)) {
        seen.add(nb);
        queue.push(nb);
      }
    }
  }
  return null;
}

/** 調度抵達結算（快速＋大亂鬥共用）：到了的武將進駐目的城，隨行兵力加進目的城守軍。
 * 第九輪：傳入 nodes 時，目的城不是武將自己勢力的城就不結算——出征攻城的行軍
 * 抵達敵城是去打仗，不是進駐；舊版在開戰前就把攻方武將寫成駐守敵城、兵力加進敵城守軍，
 * 戰鬥若被其他事件蓋掉，武將就「駐守」在中立／敵城、城歸屬卻沒變。 */
export function settleTransfers(
  generals: General[],
  turn: number,
  nowMs: number,
  mode: 'quick' | 'battle_royale',
  nodes?: MapNode[]
): {
  generals: General[];
  arrived: { general: General; destCityId: string; unitId?: string; troops?: number }[];
} {
  const arrived: { general: General; destCityId: string; unitId?: string; troops?: number }[] = [];
  const next = generals.map((g) => {
    if (!g.transfer) return g;
    const done =
      mode === 'battle_royale'
        ? g.transfer.arriveAtMs !== undefined && g.transfer.arriveAtMs !== null && nowMs >= g.transfer.arriveAtMs
        : g.transfer.arriveTurn !== undefined && g.transfer.arriveTurn !== null && turn >= g.transfer.arriveTurn;
    if (!done) return g;
    if (nodes) {
      const dest = nodes.find((n) => n.id === g.transfer!.toCityId);
      if (!dest || dest.owner !== g.faction) return g; // 攻城行軍：等戰鬥結算決定去向
    }
    arrived.push({
      general: g,
      destCityId: g.transfer.toCityId,
      unitId: g.transfer.unitId,
      troops: g.transfer.troops,
    });
    return { ...g, cityId: g.transfer.toCityId, transfer: null };
  });
  return { generals: next, arrived };
}

/** 武將能不能從某城出征：必須人在該城、沒在行軍、沒在休養。回傳不能的原因，null 表示可以。 */
export function generalMarchBlockReason(
  g: General,
  fromCityId: string,
  nodes: MapNode[],
  turn: number,
  nowMs: number,
  mode: 'quick' | 'battle_royale'
): string | null {
  if (g.transfer) {
    return `${g.name} 正在${generalLocationLabel(g, nodes, turn, nowMs, mode)}，不能同時從別處出兵。`;
  }
  if (g.restTurns > 0) return `${g.name} 體力歸零休養中（剩 ${g.restTurns} 回合）。`;
  if (g.cityId && g.cityId !== fromCityId) {
    const cityName = nodes.find((n) => n.id === g.cityId)?.name ?? '他城';
    return `${g.name} 現在在${cityName}，不在${nodes.find((n) => n.id === fromCityId)?.name ?? '出發城'}，不能從這裡出兵（請先調動他過來）。`;
  }
  return null;
}
