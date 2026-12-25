// 第十六輪邏輯：我軍等級套用、單挑距離提示、勝利條件文字、繳獲判定。
import { applyLevelUp } from '../data/generals';
import { EQUIPMENT_LIST } from '../data/equipment';
import type { ArmyLevelMode, BattleState, BattleUnit, FactionId, General } from '../types/game';

export function raiseGeneralToLevel(g: General, target: number): General {
  let out = g;
  const cap = Math.min(99, Math.max(1, Math.floor(target)));
  while (out.level < cap) out = applyLevelUp(out);
  // 升級後體力補滿，避免 99 級開局體力比例被稀釋到疲勞區
  return { ...out, stamina: out.maxStamina };
}

/**
 * 我軍等級選擇（敵軍不變）：
 * original 原樣；catch_up 我軍升到全場最高等級（至少 Lv10）；
 * level99 我軍全員 Lv99。只動玩家勢力且 owned 的武將。
 */
export function applyArmyLevelMode(
  generals: General[],
  playerFaction: Exclude<FactionId, 'neutral'>,
  mode: ArmyLevelMode | undefined
): { generals: General[]; targetLevel: number | null } {
  if (!mode || mode === 'original') return { generals, targetLevel: null };
  const highest = generals.reduce((m, g) => Math.max(m, g.level), 1);
  const target = mode === 'level99' ? 99 : Math.max(10, highest);
  return {
    generals: generals.map((g) =>
      g.faction === playerFaction && g.owned && !g.capturedBy ? raiseGeneralToLevel(g, target) : g
    ),
    targetLevel: target,
  };
}

export interface DuelHint {
  unitId: string;
  generalName: string;
  enemyName: string;
  distance: number;
  canDuelNow: boolean;
  text: string;
}

/** 單挑距離提示：我方每隊離最近敵將幾格，相鄰（1 格）且未行動＝現在可單挑。 */
export function duelHints(units: BattleUnit[], side: 'attacker' | 'defender'): DuelHint[] {
  const mine = units.filter((u) => u.side === side && u.troops > 0);
  const foes = units.filter((u) => u.side !== side && u.troops > 0 && !u.status.hidden);
  return mine.map((u) => {
    const nearest = [...foes].sort(
      (a, b) =>
        Math.abs(a.x - u.x) + Math.abs(a.y - u.y) - (Math.abs(b.x - u.x) + Math.abs(b.y - u.y))
    )[0];
    if (!nearest) {
      return { unitId: u.id, generalName: u.generalName, enemyName: '—', distance: -1, canDuelNow: false, text: `${u.generalName}：場上已無敵軍` };
    }
    const distance = Math.abs(nearest.x - u.x) + Math.abs(nearest.y - u.y);
    const canDuelNow = distance === 1 && !u.acted && u.status.confusedTurns <= 0;
    return {
      unitId: u.id,
      generalName: u.generalName,
      enemyName: nearest.generalName,
      distance,
      canDuelNow,
      text: canDuelNow
        ? `⚔ ${u.generalName} 與 ${nearest.generalName} 相鄰（距離 1 格），現在可單挑！`
        : `${u.generalName} 距 ${nearest.generalName} ${distance} 格（相鄰 1 格可單挑）`,
    };
  });
}

/** 戰場一直顯示的勝利／敗北條件（依攻守與攻城／野戰）。 */
export function battleObjectiveText(battle: BattleState): { victory: string; defeat: string } {
  if (battle.quickPlay) {
    return {
      victory: `勝利條件：快速遊玩 ${battle.quickPlay.teamSize}對${battle.quickPlay.teamSize}，殲滅敵軍${battle.isSiege ? '或攻破城門城牆' : ''}；${battle.quickPlay.maxTurns} 回合內未分勝負以剩餘兵力判定`,
      defeat: '敗北條件：我方部隊全滅，或回合上限時剩餘兵力較少',
    };
  }
  if (battle.isSiege) {
    return {
      victory: `勝利條件：殲滅守軍或攻破城門城牆，奪下${battle.targetNodeName}`,
      defeat: '敗北條件：攻方部隊全滅，進攻失敗退回出發城',
    };
  }
  return {
    victory: `勝利條件：殲滅${battle.targetNodeName}守軍`,
    defeat: '敗北條件：我方部隊全滅',
  };
}

export interface BattleLoot {
  gold: number;
  equipmentId?: string;
  equipmentName?: string;
  fromGeneralName?: string;
}

/**
 * 繳獲：打敗名將（兵力歸零的非民兵敵將）繳獲黃金，依其等級／能力計；
 * 擊敗武力或智力 ≥85 的名將另繳獲一件裝備（依武將 id 決定性挑選，可重現）。
 * 基礎勝場金（攻 200／守 100）由引擎 summary 另計，這裡只算名將繳獲加成。
 */
export function lootForDefeatedGenerals(
  units: BattleUnit[],
  winnerSide: 'attacker' | 'defender' | 'draw'
): BattleLoot {
  if (winnerSide === 'draw') return { gold: 0 };
  const defeated = units.filter(
    (u) => u.side !== winnerSide && u.troops <= 0 && !u.generalId.startsWith('militia')
  );
  let gold = 0;
  let best: BattleUnit | undefined;
  for (const u of defeated) {
    gold += 100 + (u.level ?? 1) * 10 + Math.max(u.stats.wu, u.stats.zhi);
    if (!best || Math.max(u.stats.wu, u.stats.zhi) > Math.max(best.stats.wu, best.stats.zhi)) best = u;
  }
  const loot: BattleLoot = { gold: Math.round(gold) };
  if (best && Math.max(best.stats.wu, best.stats.zhi) >= 85 && EQUIPMENT_LIST.length > 0) {
    const hash = [...best.generalId].reduce((s, c) => s + c.charCodeAt(0), 0);
    const eq = EQUIPMENT_LIST[hash % EQUIPMENT_LIST.length];
    loot.equipmentId = eq.id;
    loot.equipmentName = eq.name;
    loot.fromGeneralName = best.generalName;
  }
  return loot;
}
