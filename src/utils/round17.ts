// 第十七輪修復（線上實測 4 問題）：快速體驗目標一致、工事放置規則文案。
import type { FactionId, FortificationKind, MapNode } from '../types/game';
import { reachableAttackOrigins, reachableAttackTargets } from './attackSetup';

export interface QuickExperiencePlan {
  target: MapNode;
  origin: MapNode;
  /** true = 戰役目標城不可達，改打別城（必須明寫，不能默默換城） */
  isFallback: boolean;
  /** 不可達的戰役目標城名（fallback 時用來說明） */
  unreachableTargetNames: string[];
  notice: string;
}

/**
 * 快速體驗出兵規劃：優先打戰役目標城（依 targetCityIds 順序）；
 * 目標城全不可達才改打可達敵城，並在 notice 明寫改打哪城、為什麼。
 * 舊版默默 fallback：點官渡之戰（蜀漢）實際打長安，城名與目標對不上。
 */
export function planQuickExperience(
  nodes: MapNode[],
  targetCityIds: string[],
  faction: FactionId,
): QuickExperiencePlan | null {
  const targets = targetCityIds
    .map((id) => nodes.find((n) => n.id === id))
    .filter((n): n is MapNode => Boolean(n) && n!.owner !== faction);
  for (const target of targets) {
    const origins = reachableAttackOrigins(nodes, target.id, faction);
    if (origins.length > 0) {
      return {
        target,
        origin: origins[0].origin,
        isFallback: false,
        unreachableTargetNames: [],
        notice: `從${origins[0].origin.name}一鍵派兵進攻戰役目標城${target.name}，直接開打！`,
      };
    }
  }
  const unreachableTargetNames = targets.map((t) => t.name);
  const fallback = nodes
    .filter((n) => n.owner === faction)
    .flatMap((own) => reachableAttackTargets(nodes, own.id, faction).map((r) => ({ origin: own, target: r.target })))
    .filter((r, i, arr) => arr.findIndex((x) => x.target.id === r.target.id) === i);
  for (const { origin, target } of fallback) {
    // 出發城要真的派得出兵（有守軍），且經我方城池可達
    if (reachableAttackOrigins(nodes, target.id, faction).some((r) => r.origin.id === origin.id)) {
      return {
        target,
        origin,
        isFallback: true,
        unreachableTargetNames,
        notice: unreachableTargetNames.length > 0
          ? `戰役目標城${unreachableTargetNames.join('、')}目前經我方城池不可達，改從${origin.name}進攻${target.name}（勝利條件以${target.name}為準）。`
          : `本場沒有可攻的戰役目標城，改從${origin.name}進攻${target.name}（勝利條件以${target.name}為準）。`,
      };
    }
  }
  return null;
}

/** 工事放置規則文案：哪些可建腳下、哪些只能相鄰空格，全遊戲共用一份。 */
export function fortificationPlacementRule(kind: FortificationKind): string {
  return kind === 'camp' || kind === 'earthwork'
    ? '可建在自己腳下或相鄰空格（斜角不算相鄰）'
    : '只能建在相鄰空格，不能建在腳下、有人站的格子或斜角格';
}
