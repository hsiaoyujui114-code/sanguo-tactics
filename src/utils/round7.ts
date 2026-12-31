// 第七輪純邏輯（不碰 UI、不改輸入物件）：歷史劇本套用、城池建築、AI 難度、
// 隨機事件、外交（進貢／聯姻／盟友救援）、糧道補給、水戰、忠誠與俘虜、
// 成就、自創武將／自創地圖、戰鬥回放步驟，以及兩個補缺口的小函式。
// 兵力以人計、顯示以萬算（40000 = 4萬）；金幣／糧食沿用開局 1000／1200 的量級。

import {
  ACHIEVEMENTS,
  BUILDINGS,
  ROUND7_EVENTS,
  SCENARIOS,
  type BuildingId,
  type Difficulty,
  type ScenarioId,
} from '../data/round7';
import type { FactionEconomy, FactionId, General, MapNode } from '../types/game';

export type { BuildingId, Difficulty, ScenarioId };

const VALID_FACTIONS = ['wei', 'shu', 'wu', 'qun', 'nanman', 'neutral'];

// ---------------------------------------------------------------- 劇本

export function applyScenario(
  nodes: MapNode[],
  generals: General[],
  economies: Record<string, FactionEconomy>,
  scenarioId: ScenarioId,
  playerFaction: string,
): {
  nodes: MapNode[];
  generals: General[];
  economies: Record<string, FactionEconomy>;
  objective: string;
  targetCityIds: string[];
} {
  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];
  const nodeIds = new Set(nodes.map((n) => n.id));

  const nextNodes = nodes.map((node) => {
    const owner = scenario.ownerOverrides[node.id];
    const scale = scenario.garrisonScale[node.id];
    const garrisonTroops: Record<string, number> = {};
    for (const [unitId, count] of Object.entries(node.garrisonTroops)) {
      garrisonTroops[unitId] = scale === undefined ? count : Math.round(count * scale);
    }
    return {
      ...node,
      owner: (owner as FactionId | undefined) ?? node.owner,
      garrisonTroops,
      // 第八輪：劇本換了歸屬／武將位置後，舊防禦預案名單作廢（App 開局會按駐守重建），
      // 避免預案把已移走的武將顯示在原城（一將兩地）。
      defensePreset: { ...node.defensePreset, generalIds: [], gridPositions: [], maxTroops: Math.max(node.defensePreset.maxTroops || 0, Object.values(garrisonTroops).reduce((a,c)=>a+c,0)) },
    };
  });

  const nextGenerals = generals.map((general) => {
    const wanted = scenario.generalCity[general.id];
    if (!wanted) return { ...general };
    // 第八輪：劇本落點不在目前地圖上時（例：赤壁選了標準圖、沒有夷陵），
    // 退回該武將勢力的第一座城，不讓武將 cityId 變 null 消失／一將兩地。
    const cityId = nodeIds.has(wanted)
      ? wanted
      : nextNodes.find((n) => n.owner === general.faction)?.id;
    if (!cityId) return { ...general };
    // 劇本裡出場的武將一律視為已在場（玩家方或 AI 方皆 owned，與 createInitialGenerals 一致）
    return { ...general, cityId, owned: true, transfer: null };
  });

  const nextEconomies: Record<string, FactionEconomy> = {};
  for (const [faction, econ] of Object.entries(economies)) {
    nextEconomies[faction] =
      faction === playerFaction
        ? {
            ...econ,
            gold: econ.gold + scenario.economyBonus.gold,
            food: econ.food + scenario.economyBonus.food,
          }
        : { ...econ };
  }

  // 第八輪劇本目標一致性：目標城已是玩家或劇本盟友的，就不算要攻的目標。
  // 例：赤壁玩家選蜀，赤壁屬盟友吳，目標改為守住盟友赤壁＋攻襄陽、江陵，
  // 不再要求玩家打盟友的赤壁才算勝利。
  const allyFactions =
    scenario.id === 'chibi' && (playerFaction === 'shu' || playerFaction === 'wu')
      ? ['shu', 'wu']
      : [playerFaction];
  const targetCityIds = scenario.targetCityIds.filter((id) => {
    const owner = nextNodes.find((n) => n.id === id)?.owner;
    return owner !== undefined && !allyFactions.includes(owner);
  });
  let objective = scenario.objective;
  if (scenario.id === 'chibi' && playerFaction === 'shu') {
    objective = '與盟友吳守住赤壁渡口，並攻下襄陽、江陵，破退魏軍。';
  } else if (scenario.id === 'chibi' && playerFaction === 'wei') {
    objective = '攻下赤壁渡口、襄陽與江陵，擊破孫劉聯軍。';
  }
  return { nodes: nextNodes, generals: nextGenerals, economies: nextEconomies, objective, targetCityIds };
}

// ---------------------------------------------------------------- 建築

const BUILDING_BASE_COST: Record<BuildingId, { gold: number; food: number }> = {
  barracks: { gold: 300, food: 100 },
  farm: { gold: 200, food: 50 },
  market: { gold: 250, food: 50 },
  arrowTower: { gold: 350, food: 100 },
  wall: { gold: 400, food: 150 },
};

/** currentLevel = 目前等級（0 = 還沒蓋）；下一級費用隨等級上升。 */
export function buildingCost(id: BuildingId, currentLevel: number): { gold: number; food: number } {
  const base = BUILDING_BASE_COST[id];
  const level = Math.max(0, Math.floor(currentLevel));
  const mult = level + 1;
  return { gold: base.gold * mult, food: base.food * mult };
}

export function buildingEffects(
  buildings: Partial<Record<BuildingId, number>> | undefined,
): {
  recruitBonusTroops: number;
  foodPerTurn: number;
  goldPerTurn: number;
  wallHpBonus: number;
  gateHpBonus: number;
  arrowDamage: number;
  garrisonMorale: number;
} {
  const lv = (id: BuildingId) => Math.max(0, Math.floor(buildings?.[id] ?? 0));
  return {
    recruitBonusTroops: lv('barracks') * 5000,
    foodPerTurn: lv('farm') * 80,
    goldPerTurn: lv('market') * 80,
    wallHpBonus: lv('wall') * 10000,
    gateHpBonus: lv('wall') * 5000,
    arrowDamage: lv('arrowTower') * 800,
    garrisonMorale: lv('barracks') + lv('arrowTower') * 2 + lv('wall'),
  };
}

export function canBuildBuilding(
  node: { owner: string; buildings?: Partial<Record<BuildingId, number>> },
  econ: { gold: number; food: number },
  id: BuildingId,
  playerFaction: string,
): { ok: boolean; reason?: string } {
  if (node.owner !== playerFaction) return { ok: false, reason: '只能在自己的城池建設。' };
  const def = BUILDINGS.find((b) => b.id === id);
  if (!def) return { ok: false, reason: '沒有這種建築。' };
  const current = Math.max(0, Math.floor(node.buildings?.[id] ?? 0));
  if (current >= def.maxLevel) return { ok: false, reason: `${def.name}已達最高等級（${def.maxLevel} 級）。` };
  const cost = buildingCost(id, current);
  if (econ.gold < cost.gold) return { ok: false, reason: `金幣不足：需要 ${cost.gold}，目前 ${econ.gold}。` };
  if (econ.food < cost.food) return { ok: false, reason: `糧食不足：需要 ${cost.food}，目前 ${econ.food}。` };
  return { ok: true };
}

// ---------------------------------------------------------------- AI 難度

export function difficultyParams(d: Difficulty | undefined): {
  aiTroopMult: number;
  aiScoreBonus: number;
  aiUsesSupplyCut: boolean;
  aiEncircles: boolean;
  aiAttacksPlayer: boolean;
  aiGeneralsPerAttack: number;
  // 第十一輪新增旗標（不改既有數值）：困難 AI 會用合擊、會變陣剋制玩家陣型
  // （決策邏輯見 utils/round11.ts hardAiBattleDecision）。簡單／普通皆 false。
  aiUsesCombined: boolean;
  aiCounterFormation: boolean;
} {
  switch (d) {
    case 'easy':
      return {
        aiTroopMult: 0.7,
        aiScoreBonus: -20,
        aiUsesSupplyCut: false,
        aiEncircles: false,
        aiAttacksPlayer: false,
        aiGeneralsPerAttack: 1,
        aiUsesCombined: false,
        aiCounterFormation: false,
      };
    case 'hard':
      return {
        aiTroopMult: 1.3,
        aiScoreBonus: 25,
        aiUsesSupplyCut: true,
        aiEncircles: true,
        aiAttacksPlayer: true,
        aiGeneralsPerAttack: 3,
        aiUsesCombined: true,
        aiCounterFormation: true,
      };
    default: // normal 或未設定
      return {
        aiTroopMult: 1,
        aiScoreBonus: 0,
        aiUsesSupplyCut: false,
        aiEncircles: false,
        aiAttacksPlayer: true,
        aiGeneralsPerAttack: 2,
        aiUsesCombined: false,
        aiCounterFormation: false,
      };
  }
}

export function adjustAiScore(
  score: number,
  d: Difficulty | undefined,
  ctx?: {
    targetOwner?: string;
    playerFaction?: string;
    isSupplyCity?: boolean;
    targetGarrison?: number; // 目標城守軍總數（人），困難 AI 挑弱城用
  },
): number {
  const params = difficultyParams(d);
  const isPlayerCity =
    ctx?.targetOwner !== undefined &&
    ctx?.playerFaction !== undefined &&
    ctx.targetOwner === ctx.playerFaction;
  if (d === 'easy') {
    if (isPlayerCity) return -100; // 簡單 AI 不打玩家城
    return score * 0.7 + params.aiScoreBonus;
  }
  if (d === 'hard') {
    let adjusted = score + params.aiScoreBonus;
    if (ctx?.isSupplyCity) adjusted += 30; // 優先斷糧城
    if (ctx?.targetGarrison !== undefined && ctx.targetGarrison < 20000) adjusted += 20; // 挑弱城（守軍不足 2萬）
    return adjusted;
  }
  return score + params.aiScoreBonus;
}

// ---------------------------------------------------------------- 隨機事件

const EVENT_EFFECTS: Record<
  string,
  { gold: number; food: number; loyalty: number; reputation: number; banditCity?: boolean }
> = {
  yellow_turban: { gold: -100, food: -200, loyalty: -5, reputation: -3, banditCity: true },
  locust: { gold: 0, food: -400, loyalty: -3, reputation: 0 },
  harvest: { gold: 100, food: 500, loyalty: 5, reputation: 2 },
  general_joins: { gold: 0, food: 0, loyalty: 8, reputation: 5 },
  lord_sick: { gold: -50, food: 0, loyalty: -4, reputation: -2 },
  merchant: { gold: 400, food: 100, loyalty: 2, reputation: 3 },
};

/**
 * 約每 4 回合才可能觸發：只有 turn 為 4 的倍數時才擲骰，
 * 且有 25% 機率平安無事。random 可注入方便測試（第一次呼叫決定是否觸發，
 * 第二次依權重挑事件）。
 */
export function rollRound7Event(
  turn: number,
  random: () => number = Math.random,
): {
  id: string;
  name: string;
  desc: string;
  gold: number;
  food: number;
  loyalty: number;
  reputation: number;
  banditCity?: boolean;
} | null {
  if (turn <= 0 || turn % 4 !== 0) return null;
  if (random() >= 0.75) return null;
  const totalWeight = ROUND7_EVENTS.reduce((sum, e) => sum + e.weight, 0);
  let pick = random() * totalWeight;
  const chosen =
    ROUND7_EVENTS.find((e) => {
      pick -= e.weight;
      return pick < 0;
    }) ?? ROUND7_EVENTS[ROUND7_EVENTS.length - 1];
  const effect = EVENT_EFFECTS[chosen.id] ?? { gold: 0, food: 0, loyalty: 0, reputation: 0 };
  return { id: chosen.id, name: chosen.name, desc: chosen.desc, ...effect };
}

// ---------------------------------------------------------------- 外交

/** 進貢一次要花的金幣：名聲越高，對方越不稀罕，進貢要花更多才有效果。 */
export function tributeCost(reputation: number): number {
  return 200 + Math.max(0, Math.round(reputation)) * 5;
}

/** 背叛盟友後的名聲（扣 30，下限 0）。 */
export function reputationAfterBetrayal(rep: number): number {
  return Math.max(0, rep - 30);
}

export function marriageAllianceEffect(): { reputation: number; loyalty: number; truceTurns: number; goldCost: number } {
  // 第八輪：聯姻要花聘禮 300 金（舊版免費，介面也沒顯示成本）
  return { reputation: 10, loyalty: 5, truceTurns: 10, goldCost: 300 };
}

export function allyHelpDecision(args: {
  allyFaction: string;
  attackerFaction: string;
  reputation: number;
  random?: () => number;
}): { helps: boolean; reason: string } {
  if (args.allyFaction === args.attackerFaction) {
    return { helps: false, reason: '進攻者就是盟友自己，無法救援。' };
  }
  // 名聲 0 時 30% 來援，名聲 100 時 90% 來援
  const chance = 0.3 + (Math.min(100, Math.max(0, args.reputation)) / 100) * 0.6;
  const roll = (args.random ?? Math.random)();
  return roll < chance
    ? { helps: true, reason: '盟友念在交情與你的名聲，派兵來援！' }
    : { helps: false, reason: '盟友自顧不暇，這次沒有派兵。' };
}

// ---------------------------------------------------------------- 糧道補給

/** 出征糧耗：每 1萬兵、每格距離耗 20 糧（4萬兵走 3 格 = 240 糧）。 */
export function supplyNeed(troops: number, distance: number): number {
  if (troops <= 0 || distance <= 0) return 0;
  return Math.ceil(troops / 10000) * 20 * Math.ceil(distance);
}

export function supplyStatus(args: {
  troops: number;
  distance: number;
  food: number;
  supplyCut?: boolean;
}): { ok: boolean; foodCost: number; moralePenalty: number; desc: string } {
  const foodCost = supplyNeed(args.troops, args.distance);
  if (args.supplyCut) {
    return {
      ok: false,
      foodCost,
      moralePenalty: 20,
      desc: '糧道被斷！大軍無糧，士氣大跌（-20）。',
    };
  }
  if (args.food < foodCost) {
    return {
      ok: false,
      foodCost,
      moralePenalty: 10,
      desc: `糧食不足：需要 ${foodCost}，目前只有 ${args.food}，士氣 -10。`,
    };
  }
  return { ok: true, foodCost, moralePenalty: 0, desc: `糧草充足，耗糧 ${foodCost}。` };
}

// ---------------------------------------------------------------- 水戰

export function navalModifier(args: {
  isNavy: boolean;
  terrain: string;
  wind: 'east' | 'west' | 'calm';
  movingEast: boolean;
  fireShip?: boolean;
}): { damageMult: number; moveBonus: number; desc: string } {
  const onWater = args.terrain === 'water' || args.terrain === 'river';
  let damageMult = 1;
  let moveBonus = 0;
  const notes: string[] = [];

  if (onWater && args.isNavy) {
    damageMult += 0.3;
    moveBonus += 1;
    notes.push('水軍在水上如魚得水，傷害 +30%、移動 +1');
  } else if (onWater && !args.isNavy) {
    damageMult -= 0.2;
    notes.push('陸軍在水上站不穩，傷害 -20%');
  }

  const tailwind =
    (args.wind === 'east' && args.movingEast) || (args.wind === 'west' && !args.movingEast);
  const headwind =
    (args.wind === 'east' && !args.movingEast) || (args.wind === 'west' && args.movingEast);
  if (onWater && tailwind) {
    damageMult += 0.15;
    moveBonus += 1;
    notes.push('順風行船，傷害 +15%、移動 +1');
  } else if (onWater && headwind) {
    damageMult -= 0.1;
    notes.push('逆風行船，傷害 -10%');
  }

  if (args.fireShip && onWater) {
    damageMult += 0.5;
    notes.push('火船衝入敵船陣，傷害 +50%');
  } else if (args.fireShip && !onWater) {
    notes.push('火船只能在水上用，這次沒有效果');
  }

  return {
    damageMult: Math.max(0.1, Math.round(damageMult * 100) / 100),
    moveBonus,
    desc: notes.length > 0 ? notes.join('；') + '。' : '平常地形，無水戰加減成。',
  };
}

// ---------------------------------------------------------------- 忠誠與俘虜

/** 回傳忠誠變化量（不是新忠誠值）。 */
export function loyaltyDrift(args: {
  loyalty: number;
  reputation: number;
  paidFeast?: boolean;
  lostBattle?: boolean;
}): number {
  let drift = 0;
  if (args.reputation >= 70) drift += 2;
  else if (args.reputation >= 40) drift += 1;
  else if (args.reputation < 20) drift -= 2;
  if (args.paidFeast) drift += 5; // 設宴犒賞
  if (args.lostBattle) drift -= 4;
  // 忠誠已滿時正向變化打折，避免無意義累積
  if (args.loyalty >= 100 && drift > 0) drift = 0;
  return drift;
}

export function shouldDefect(loyalty: number, random: () => number = Math.random): boolean {
  if (loyalty >= 50) return false;
  // 忠誠 49 → 約 2% 叛逃；忠誠 0 → 50%
  const chance = (50 - Math.max(0, loyalty)) / 100;
  return random() < chance;
}

export function prisonerOutcome(d: 'recruit' | 'release' | 'execute'): {
  reputation: number;
  loyaltyAll: number;
  desc: string;
} {
  switch (d) {
    case 'recruit':
      return { reputation: 3, loyaltyAll: 2, desc: '招降入隊，名聲 +3，全軍忠誠 +2。' };
    case 'release':
      return { reputation: 8, loyaltyAll: 0, desc: '釋放俘虜，仁義之名傳開，名聲 +8。' };
    case 'execute':
      return { reputation: -15, loyaltyAll: -5, desc: '處決俘虜，名聲大損 -15，全軍忠誠 -5。' };
  }
}

// ---------------------------------------------------------------- 成就

export interface AchievementProgress {
  id: string;
  name: string;
  desc: string;
  progress: number;
  target: number;
  unlocked: boolean;
}

export function evaluateAchievements(input: {
  generalsOwned: number;
  citiesOwned: number;
  totalCities: number;
  duelsWon: number;
  duelStreak?: number;
  siegesWon: number;
  kills: number;
  encirclementWins?: number;
  surrenders?: number;
}): AchievementProgress[] {
  const progressOf = (id: string): number => {
    switch (id) {
      case 'generals_10':
      case 'generals_30':
        return input.generalsOwned;
      case 'cities_10':
        return input.citiesOwned;
      case 'unify':
        return input.totalCities > 0 && input.citiesOwned >= input.totalCities ? 1 : 0;
      case 'duels_5':
        return input.duelsWon;
      case 'duel_streak_3':
        return input.duelStreak ?? 0;
      case 'sieges_10':
        return input.siegesWon;
      case 'kills_300k':
        return input.kills;
      case 'encirclement_win':
        return input.encirclementWins ?? 0;
      case 'surrender_1':
        return input.surrenders ?? 0;
      default:
        return 0;
    }
  };
  return ACHIEVEMENTS.map((a) => {
    const progress = Math.max(0, progressOf(a.id));
    return { ...a, progress, unlocked: progress >= a.target };
  });
}

const ACHIEVEMENTS_KEY = 'sanguo_achievements_v1';

export function loadAchievements(): AchievementProgress[] {
  try {
    const raw = localStorage.getItem(ACHIEVEMENTS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as AchievementProgress[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * 第九輪成就跨局累計：本局進度與已存進度取最大值、已解鎖不退回。
 * 舊版只存不讀，新開一局武將任務歸零，單挑成就就從 1/5 變回 0/5。
 */
export function mergeAchievementProgress(
  current: AchievementProgress[],
  saved: AchievementProgress[]
): AchievementProgress[] {
  const savedById = new Map(saved.map((a) => [a.id, a]));
  return current.map((a) => {
    const prev = savedById.get(a.id);
    if (!prev) return a;
    const progress = Math.max(a.progress, prev.progress ?? 0);
    return { ...a, progress, unlocked: a.unlocked || prev.unlocked || progress >= a.target };
  });
}

export function saveAchievements(list: AchievementProgress[]): void {
  try {
    localStorage.setItem(ACHIEVEMENTS_KEY, JSON.stringify(list));
  } catch {
    // 本機存不了就忽略，不擋遊戲
  }
}

// ---------------------------------------------------------------- 自創武將

export interface CustomGeneralInput {
  name: string;
  faction: string;
  wu: number;
  tong: number;
  zhi: number;
  zheng: number;
  mei: number;
  deed: string;
  color: string;
}

export function validateCustomGeneral(input: CustomGeneralInput): { ok: boolean; reason?: string } {
  if (!input.name || input.name.trim().length === 0) return { ok: false, reason: '武將名字不能空白。' };
  if (input.name.trim().length > 8) return { ok: false, reason: '武將名字最多 8 個字。' };
  if (!VALID_FACTIONS.includes(input.faction) || input.faction === 'neutral') {
    return { ok: false, reason: '勢力必須是魏、蜀、吳、群雄或南蠻。' };
  }
  const stats: [string, number][] = [
    ['武力', input.wu],
    ['統率', input.tong],
    ['智力', input.zhi],
    ['政治', input.zheng],
    ['魅力', input.mei],
  ];
  for (const [label, value] of stats) {
    if (!Number.isFinite(value) || value < 1 || value > 100) {
      return { ok: false, reason: `${label}必須在 1 到 100 之間。` };
    }
  }
  if (!input.color || input.color.trim().length === 0) return { ok: false, reason: '請選一個代表色。' };
  return { ok: true };
}

export function customGeneralToGeneral(input: CustomGeneralInput): General {
  const stats = {
    wu: Math.round(input.wu),
    tong: Math.round(input.tong),
    zhi: Math.round(input.zhi),
    zheng: Math.round(input.zheng),
    mei: Math.round(input.mei),
  };
  const primaryStat = (Object.entries(stats) as [keyof typeof stats, number][]).reduce((best, cur) =>
    cur[1] > best[1] ? cur : best,
  )[0];
  // id 由名字推導（同名同 id，方便去重），custom_ 開頭與內建武將區分
  const slug = Array.from(input.name.trim())
    .map((ch) => ch.codePointAt(0)!.toString(36))
    .join('_');
  return {
    id: `custom_${slug}`,
    name: input.name.trim(),
    title: input.deed?.trim() ? input.deed.trim() : '自創武將',
    faction: input.faction as Exclude<FactionId, 'neutral'>,
    primaryStat,
    level: 1,
    exp: 0,
    rank: 0,
    stats,
    stamina: 100,
    maxStamina: 100,
    restTurns: 0,
    loyalty: 90,
    equippedStratagems: [],
    equipment: {},
    owned: true,
    tasks: { siegesWon: 0, duelsWon: 0, stratagemsHit: 0, troopsKilled: 0, completedTasks: [] },
    capturedBy: null,
    cityId: null,
  };
}

// ---------------------------------------------------------------- 自創地圖

export interface CustomMapInput {
  name: string;
  owners: Record<string, string>; // cityId -> factionId
}

export function validateCustomMap(
  input: CustomMapInput,
  nodeIds: string[],
): { ok: boolean; reason?: string } {
  if (!input.name || input.name.trim().length === 0) return { ok: false, reason: '地圖名字不能空白。' };
  const entries = Object.entries(input.owners ?? {});
  if (entries.length === 0) return { ok: false, reason: '至少要指定一座城的歸屬。' };
  const known = new Set(nodeIds);
  for (const [cityId, faction] of entries) {
    if (!known.has(cityId)) return { ok: false, reason: `地圖裡沒有「${cityId}」這座城。` };
    if (!VALID_FACTIONS.includes(faction)) return { ok: false, reason: `「${faction}」不是有效勢力。` };
  }
  if (!entries.some(([, faction]) => faction !== 'neutral')) {
    return { ok: false, reason: '至少要有一座城屬於某個勢力，不能全部中立。' };
  }
  return { ok: true };
}

export function applyCustomMap(nodes: MapNode[], input: CustomMapInput): MapNode[] {
  return nodes.map((node) => {
    const owner = input.owners[node.id];
    return owner ? { ...node, owner: owner as FactionId } : { ...node };
  });
}

const CUSTOM_GENERAL_KEY = 'sanguo_custom_general_v1';
const CUSTOM_MAP_KEY = 'sanguo_custom_map_v1';

export function saveCustomGeneral(input: CustomGeneralInput): void {
  try {
    localStorage.setItem(CUSTOM_GENERAL_KEY, JSON.stringify(input));
  } catch {
    // 忽略
  }
}

export function loadCustomGeneral(): CustomGeneralInput | null {
  try {
    const raw = localStorage.getItem(CUSTOM_GENERAL_KEY);
    return raw ? (JSON.parse(raw) as CustomGeneralInput) : null;
  } catch {
    return null;
  }
}

export function saveCustomMap(input: CustomMapInput): void {
  try {
    localStorage.setItem(CUSTOM_MAP_KEY, JSON.stringify(input));
  } catch {
    // 忽略
  }
}

export function loadCustomMap(): CustomMapInput | null {
  try {
    const raw = localStorage.getItem(CUSTOM_MAP_KEY);
    return raw ? (JSON.parse(raw) as CustomMapInput) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- 戰鬥回放

export interface ReplayStep {
  index: number;
  turn: number;
  log: string;
  // 第九輪：帶 generalId／faction 才能在回放顯示人物頭像（舊版只有名字首字色塊）
  units: { id: string; generalId?: string; faction?: string; name: string; side: string; x: number; y: number; troops: number; morale: number }[];
  gateHp: number;
  wallHp: number;
  // 第九輪：帶地形／攻城資訊，回放棋盤才畫得出城牆與地形（舊版純色塊）
  gridSize?: number;
  isSiege?: boolean;
  terrain?: string[][];
  maxGateHp?: number;
  maxWallHp?: number;
}

/**
 * 把一場戰鬥的 log 逐步拆成回放步驟：每條 log 一步，單位／城門／城牆
 * 用戰鬥結束時的快照（呼叫端若有逐回合快照可自行覆蓋）。至少回傳一步。
 */
export function makeReplaySteps(battle: {
  turn: number;
  logs: string[];
  units: any[];
  gateHp: number;
  wallHp: number;
  gridSize?: number;
  isSiege?: boolean;
  terrain?: string[][];
  maxGateHp?: number;
  maxWallHp?: number;
}): ReplayStep[] {
  const snapshot = (battle.units ?? []).map((u) => ({
    id: String(u.id ?? ''),
    generalId: u.generalId ? String(u.generalId) : undefined,
    faction: u.faction ? String(u.faction) : undefined,
    name: String(u.generalName ?? u.name ?? ''),
    side: String(u.side ?? ''),
    x: Number(u.x ?? 0),
    y: Number(u.y ?? 0),
    troops: Number(u.troops ?? 0),
    morale: Number(u.morale ?? 0),
  }));
  const logs = battle.logs && battle.logs.length > 0 ? battle.logs : ['戰鬥開始'];
  return logs.map((log, index) => ({
    index,
    turn: battle.turn,
    log,
    units: snapshot.map((u) => ({ ...u })),
    gateHp: battle.gateHp,
    wallHp: battle.wallHp,
    gridSize: battle.gridSize,
    isSiege: battle.isSiege,
    terrain: battle.terrain,
    maxGateHp: battle.maxGateHp,
    maxWallHp: battle.maxWallHp,
  }));
}

// ---------------------------------------------------------------- 補缺口

/** A 缺口：招募只能在自己的城。非玩家城回明確提示，玩家城回 null（可招募）。 */
export function recruitBlockReason(
  node: { owner: string; name: string } | null | undefined,
  playerFaction: string,
): string | null {
  if (!node) return '請先選一座城池再招募。';
  if (node.owner !== playerFaction) {
    return `「${node.name}」不是你的城池，不能在這裡招募。請選一座自己的城。`;
  }
  return null;
}

/**
 * B 缺口補算：援軍加入後重新計算圍攻面數與加成。
 * 與 battleEngine 一致：倍率 1 + 0.1×(面數−1)，上限 1.3（面數上限 4）；
 * 守軍士氣懲罰 5×(面數−1)；3 面以上守軍無路可退。
 */
export function encirclementAfterReinforcement(
  currentSides: number,
  addedSides: number,
): { sides: number; mult: number; moralePenalty: number; noRetreat: boolean } {
  const sides = Math.max(1, Math.min(4, Math.floor(currentSides) + Math.floor(addedSides)));
  return {
    sides,
    mult: sides >= 2 ? Math.min(1.3, 1 + 0.1 * (sides - 1)) : 1,
    moralePenalty: sides >= 2 ? 5 * (sides - 1) : 0,
    noRetreat: sides >= 3,
  };
}
