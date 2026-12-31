// 開局兵力保證（Alan 2026-12-15）：「一開始我方的軍隊要至少一個城超過五萬」，
// 後補充「我是想要可以進攻五萬人，守城也要人」——派五萬出去進攻後，
// 城裡還要留得下守軍，不能派完變空城。所以主城補到 90000：
// 派 6 萬進攻還留 3 萬守城（派 5 萬留 4 萬）。作法是把我方守軍最多的城
// （同兵力時優先首都／名城）補到 90000；本來就超過 9 萬就不動。
// 帳本一致：補進城裡的每一種兵，同數量也補進我方總兵池，
// 進攻選擇的上限（城守軍／總兵池取小）才派得出去，不是只改顯示數字。
// 防禦預案上限（defensePreset.maxTroops，預設 50000）同步拉到至少 90000，
// 守城戰才真的出得了這 9 萬，不會被預案上限截掉。
// AI 勢力不跟著調：Alan 只說我方；AI 首都 4 萬、名城 5.2 萬維持原平衡，
// 平衡影響：AI 不跟著調（首都 4 萬、名城 5.2 萬），我方主城 9 萬是明顯開局優勢，
// 派 6 萬攻城勝算很高；但派出去的兵受統兵上限／政令／糧耗限制，城裡留守 3 萬，
// AI 攻主城時守軍出戰上限同步拉到 9 萬不會被截。Alan 試玩覺得太強可再調低。
// 我方開局零城時（例：群雄在標準／水戰／山地圖原本沒有城）：
// 給一座中立城當主城（優先中型城，避開有皇帝的名城），再補到 90000。

import type { FactionEconomy, FactionId, MapNode } from '../types/game';

/** 我方主城開局守軍目標：90000（派 6 萬進攻、留 3 萬守城）。 */
export const PLAYER_STARTING_GARRISON_TARGET = 90000;

export function garrisonSum(node: MapNode): number {
  return Object.values(node.garrisonTroops).reduce((s, c) => s + Math.max(0, c), 0);
}

const TIER_RANK: Record<MapNode['tier'], number> = {
  famous: 3,
  capital: 2,
  medium: 1,
  small: 0,
};

export interface StartingGarrisonResult {
  nodes: MapNode[];
  economies: Record<string, FactionEconomy>;
  /** 被保證超過五萬的那座城 id（我方零城且地圖也沒城可給時為 null） */
  cityId: string | null;
  cityName: string | null;
  /** 該城開局守軍總數（補完後） */
  garrisonTotal: number;
  /** 這次實際補了多少兵（本來就超過五萬＝0） */
  addedTroops: number;
  /** 是否因為我方零城而新給了一座中立城 */
  grantedCity: boolean;
}

/**
 * 保證玩家勢力開局主城守軍 90000（派五萬進攻後還留得下守軍）。
 * 純函式：不改輸入物件，回傳新的 nodes／economies。
 * 呼叫時機：劇本／自創地圖套用完之後、正式開局之前，
 * 這樣快速遊戲、歷史戰役、劇情模式、大亂鬥都成立。
 */
export function ensurePlayerStartingGarrison(
  nodes: MapNode[],
  economies: Record<string, FactionEconomy>,
  playerFaction: FactionId,
): StartingGarrisonResult {
  const playerNodes = nodes.filter((n) => n.owner === playerFaction);
  let grantedCity = false;
  let target: MapNode | undefined;

  if (playerNodes.length > 0) {
    // 我方守軍最多的城；同兵力優先名城／首都（主城感），再比 id 保持穩定。
    target = [...playerNodes].sort(
      (a, b) =>
        garrisonSum(b) - garrisonSum(a) ||
        TIER_RANK[b.tier] - TIER_RANK[a.tier] ||
        a.id.localeCompare(b.id),
    )[0];
  } else {
    // 我方零城：給中立城當主城。優先中型城（例：襄陽），避開有皇帝的名城，
    // 免得開局白拿皇帝加成；真的沒有中立城才退而求其次。
    const neutralCities = nodes.filter((n) => n.owner === 'neutral' && n.type === 'city');
    target =
      neutralCities.find((n) => n.tier === 'medium' && !n.hasEmperor) ||
      neutralCities.find((n) => n.tier === 'small' && !n.hasEmperor) ||
      neutralCities.find((n) => !n.hasEmperor) ||
      neutralCities[0] ||
      nodes.find((n) => n.owner === 'neutral');
    grantedCity = Boolean(target);
  }

  if (!target) {
    return {
      nodes,
      economies,
      cityId: null,
      cityName: null,
      garrisonTotal: 0,
      addedTroops: 0,
      grantedCity: false,
    };
  }

  const currentTotal = garrisonSum(target);
  const addedTroops = Math.max(0, PLAYER_STARTING_GARRISON_TARGET - currentTotal);

  // 補兵分配：照該城原本兵種比例放大（四捨五入到 500），差額補到最多的一種，
  // 總數精確等於目標；城裡原本沒兵時給民兵＋短弓。
  const nextGarrison: Record<string, number> = { ...target.garrisonTroops };
  const addedByUnit: Record<string, number> = {};
  if (addedTroops > 0) {
    const entries = Object.entries(nextGarrison).filter(([, c]) => c > 0);
    if (entries.length === 0) {
      nextGarrison.t1_militia = 55000;
      nextGarrison.t1_short_bow = PLAYER_STARTING_GARRISON_TARGET - 35000;
      addedByUnit.t1_militia = 55000;
      addedByUnit.t1_short_bow = PLAYER_STARTING_GARRISON_TARGET - 35000;
    } else {
      let allocated = 0;
      for (const [unitId, count] of entries) {
        const add = Math.round(((count / currentTotal) * addedTroops) / 500) * 500;
        addedByUnit[unitId] = add;
        allocated += add;
      }
      const biggest = entries.sort((a, b) => b[1] - a[1])[0][0];
      addedByUnit[biggest] += addedTroops - allocated;
      for (const [unitId, add] of Object.entries(addedByUnit)) {
        nextGarrison[unitId] = (nextGarrison[unitId] || 0) + add;
      }
    }
  }

  const finalTotal = Object.values(nextGarrison).reduce((s, c) => s + c, 0);
  const nextNodes = nodes.map((n) =>
    n.id === target!.id
      ? {
          ...n,
          owner: playerFaction,
          garrisonTroops: nextGarrison,
          defensePreset: {
            ...n.defensePreset,
            // 守城出戰上限至少容得下整座城守軍，9 萬才真的守得了城。
            maxTroops: Math.max(n.defensePreset.maxTroops || 0, finalTotal),
          },
        }
      : n,
  );

  // 帳本一致：補進城裡的兵，同兵種同數量補進我方總兵池；
  // 而且總兵池每一兵種至少涵蓋主城該兵種守軍（例：強弩兵原本池裡是 0），
  // 進攻選擇上限（城守軍／總兵池取小）才真的派得滿主城的兵。
  let nextEconomies = economies;
  const playerEcon = economies[playerFaction];
  if (playerEcon) {
    const troopPool = { ...playerEcon.troopPool };
    for (const [unitId, add] of Object.entries(addedByUnit)) {
      if (add !== 0) troopPool[unitId] = (troopPool[unitId] || 0) + add;
    }
    // 總兵池至少涵蓋我方所有城守軍（不只主城），否則各城加總會比總兵池多、
    // 畫面出現未駐城負數（同學實玩差 0.2 萬）。池本來較多的兵種保留預備兵。
    const cityByUnit: Record<string, number> = {};
    for (const n of nextNodes.filter((x) => x.owner === playerFaction)) {
      for (const [unitId, count] of Object.entries(n.garrisonTroops)) cityByUnit[unitId] = (cityByUnit[unitId] || 0) + Math.max(0, count);
    }
    for (const [unitId, count] of Object.entries(cityByUnit)) {
      if ((troopPool[unitId] || 0) < count) troopPool[unitId] = count;
    }
    nextEconomies = {
      ...economies,
      [playerFaction]: { ...playerEcon, troopPool },
    };
  }

  return {
    nodes: nextNodes,
    economies: nextEconomies,
    cityId: target.id,
    cityName: target.name,
    garrisonTotal: finalTotal,
    addedTroops,
    grantedCity,
  };
}
