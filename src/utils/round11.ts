// 第十一輪純邏輯（不碰 UI、不 mutate 輸入）：劇情選擇套用、武將成長學計謀、
// 攻城器械傷害、水戰船種與風向／火船、季節天氣、困難 AI 反制決策。
// 資料表在 src/data/round11.ts；所有數值皆為本輪新增並逐項註解，
// 不改既有平衡（全體／部分攻擊等既有公式完全不動）。

import {
SEASON_BASE_EFFECTS,
SEASON_NAMES,
SHIP_TYPES,
SIEGE_ENGINES,
type Season,
type StoryChoice,
} from '../data/round11';
import { FORMATION_COUNTERS, counterFormationsAgainst, getFormationCounterMult} from '../data/formations';
import {
STRATAGEMS,
STRATAGEM_MAP,
canLearnStratagem as canLearnByZhi,
getMaxStratagemSlots,
} from '../data/stratagems';
import type { Difficulty, FormationId, General, StratagemDefinition, WeatherType} from '../types/game';

export type { Season, StoryChoice};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- 劇情模式

export interface StoryEconomyLike {
gold: number;
food: number;
reputation?: number; // 未設定時以 50 計（FactionEconomy.reputation 本來就可缺）
morale?: number; // 未設定時以 50 計
}

/**
* 套用劇情選擇：回傳新值與 log，不 mutate 輸入。
* 新增規則：gold／food 下限 0（不會選到負數），reputation／morale clamp 0..100。
*/
export function applyStoryChoice(
economyLike: StoryEconomyLike,
choice: StoryChoice,
): { gold: number; food: number; reputation: number; morale: number; log: string} {
const { effect} = choice;
const gold = Math.max(0, economyLike.gold + effect.gold);
const food = Math.max(0, economyLike.food + effect.food);
const reputation = clamp((economyLike.reputation?? 50) + effect.reputation, 0, 100);
const morale = clamp((economyLike.morale?? 50) + effect.morale, 0, 100);
const delta = (label: string, v: number) => (v === 0? '': `${label} ${v > 0? '+': ''}${v}`);
const parts = [
delta('金幣', effect.gold),
delta('糧食', effect.food),
delta('名聲', effect.reputation),
delta('士氣', effect.morale),
].filter(Boolean);
return {
gold,
food,
reputation,
morale,
log: `${choice.label}：${parts.length > 0? parts.join('、'): '無變化'}。`,
};
}

// ---------------------------------------------------------------- 武將成長

/**
* 新增等級門檻：依計謀智力門檻分四階——
* 智力門檻 50（初級）Lv5、70（中級）Lv10、85（高級）Lv15、92（絕學）Lv20。
* 未知 id 回傳 Infinity（永遠學不了）。
*/
export function stratagemLearnLevel(stratagemId: string): number {
const def = STRATAGEM_MAP[stratagemId];
if (!def) return Infinity;
if (def.zhiThreshold >= 92) return 20;
if (def.zhiThreshold >= 85) return 15;
if (def.zhiThreshold >= 70) return 10;
return 5;
}

/**
* 現在能不能學這個計謀（全部條件同時成立才 true）：
* 1. 計謀 id 真實存在於 stratagems.ts；
* 2. 還沒學過（equippedStratagems 內沒有，已學不可重學）；
* 3. 等級達到 stratagemLearnLevel 門檻（Lv5／10／15／20）；
* 4. 智力達到計謀門檻，或是該計謀的專屬武將（沿用 stratagems.ts 既有規則）；
* 5. 計謀格未滿（沿用 getMaxStratagemSlots：智 90+ 四格、80+ 三格、60+ 兩格、其餘一格）。
*/
export function canLearnStratagem(general: General, stratagemId: string): boolean {
const def = STRATAGEM_MAP[stratagemId];
if (!def) return false;
if (general.equippedStratagems.includes(stratagemId)) return false;
if (general.level < stratagemLearnLevel(stratagemId)) return false;
if (!canLearnByZhi(general.id, general.stats.zhi, stratagemId)) return false;
if (general.equippedStratagems.length >= getMaxStratagemSlots(general.stats.zhi)) return false;
return true;
}

/** 現在可學的計謀清單（回傳 stratagems.ts 的定義物件，含 id／name／門檻）。 */
export function learnableStratagemsFor(general: General): StratagemDefinition[] {
return STRATAGEMS.filter((s) => canLearnStratagem(general, s.id));
}

/**
* 學計謀：回傳新 General（不 mutate 原武將）。
* 學得成：equippedStratagems 尾端加上該 id；
* 學不成（已學／等級不足／智力不足／格滿／未知 id）：回傳內容相同的新物件。
*/
export function learnStratagem(general: General, stratagemId: string): General {
if (!canLearnStratagem(general, stratagemId)) {
return {...general, equippedStratagems: [...general.equippedStratagems]};
}
return {...general, equippedStratagems: [...general.equippedStratagems, stratagemId]};
}

// ---------------------------------------------------------------- 攻城器械

/**
* 攻城器械一回合傷害（新增公式）：
* 基礎傷害 = min(操作兵力, 20000) × 0.2（2萬兵操作上限，再多人不加傷）；
* 城門傷害 = min(6000, 基礎 × gateMult)、城牆傷害 = min(6000, 基礎 × wallMult)。
* 上限 6000 對照城牆建築每級 +10000 耐久：一台器械一回合打不穿一級城牆。
* 未知器械 id 或兵力 ≤ 0 回傳 { gate: 0, wall: 0}。
*/
export function siegeEngineDamage(
engineId: string,
troops: number,
): { gate: number; wall: number} {
const engine = SIEGE_ENGINES.find((e) => e.id === engineId);
if (!engine || troops <= 0) return { gate: 0, wall: 0};
const base = Math.min(troops, 20000) * 0.2;
return {
gate: Math.min(6000, Math.round(base * engine.gateMult)),
wall: Math.min(6000, Math.round(base * engine.wallMult)),
};
}

// ---------------------------------------------------------------- 水戰擴大

export type WindDirection = 'east' | 'west' | 'calm';
export type Heading = 'east' | 'west';

/**
* 船種＋風向修正（新增數值）。風向慣例與 utils/round7 navalModifier 一致：
* wind 'east' 且向東行 = 順風；wind 'west' 且向西行 = 順風；反之逆風。
* 順風：攻 ×1.2、移動 +1（火船順風再 +0.1，火勢更猛）；
* 逆風：攻 ×0.85、移動 -1（移動加成下限 -1，不會倒退）；
* 無風：只套船種本身數值。未知船種 id 回傳中性 { atkMult: 1, defMult: 1, moveBonus: 0}。
*/
export function navalWindModifier(
shipId: string,
windDirection: WindDirection,
heading: Heading,
): { atkMult: number; defMult: number; moveBonus: number; desc: string} {
const ship = SHIP_TYPES.find((s) => s.id === shipId);
if (!ship) return { atkMult: 1, defMult: 1, moveBonus: 0, desc: '未知船種，無水戰修正。'};
const tailwind =
(windDirection === 'east' && heading === 'east') ||
(windDirection === 'west' && heading === 'west');
const headwind = windDirection!== 'calm' &&!tailwind;
let atkMult = ship.atkMult;
let moveBonus = ship.moveBonus;
let windNote = '無風，船速平穩';
if (tailwind) {
atkMult *= ship.id === 'huochuan'? 1.3: 1.2;
moveBonus += 1;
windNote = ship.id === 'huochuan'? '順風放火船，火勢更猛': '順風行船';
} else if (headwind) {
atkMult *= 0.85;
moveBonus = Math.max(-1, moveBonus - 1);
windNote = '逆風行船，船速與攻勢都受影響';
}
return {
atkMult: round2(atkMult),
defMult: ship.defMult,
moveBonus,
desc: `${ship.name}：${windNote}，攻 ×${round2(atkMult)}、防 ×${ship.defMult}、移動 ${moveBonus >= 0? '+': ''}${moveBonus}。`,
};
}

/**
* 火船傷害（新增公式，回傳傷害兵力數）：
* 基礎 = min(火船兵力, 15000) × 0.25（1.5萬兵上限）；
* 敵船連環（chained）×1.5（鐵索連環一燒全燒，赤壁教訓）；
* 順風 ×1.3、逆風 ×0.7、無風 ×1；總傷害上限 8000。
* 兵力 ≤ 0 回傳 0。
*/
export function fireShipDamage(input: {
troops: number;
chained?: boolean;
wind?: 'tailwind' | 'headwind' | 'calm';
}): number {
if (input.troops <= 0) return 0;
let damage = Math.min(input.troops, 15000) * 0.25;
if (input.chained) damage *= 1.5;
if (input.wind === 'tailwind') damage *= 1.3;
else if (input.wind === 'headwind') damage *= 0.7;
return Math.min(8000, Math.round(damage));
}

// ---------------------------------------------------------------- 季節天氣

/** 回合→季節：每回合一季，春夏秋冬循環（第 1 回合春、第 4 回合冬、第 5 回合春）。 */
export function seasonForTurn(turn: number): Season {
const seasons: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const idx = ((Math.floor(turn) - 1) % 4 + 4) % 4; // turn ≤ 0 也安全落回循環
return seasons[idx];
}

/**
* 季節 × 天氣效果（新增數值；季節基礎見 data/round11 SEASON_BASE_EFFECTS，
* 天氣修正如下，皆為乘算、結果四捨五入到小數第二位）：
* - 雨 rain：火計 ×0.5（雨天火燒不起來，任何季節 fireMult 都 < 1）、
* 伏兵 ×1.1、糧耗 ×1.05、行軍體耗 ×1.1；
* - 霧 fog：伏兵 ×1.3（霧中伏兵最強，任何季節 ambushMult 都 > 1）、火計 ×0.9；
* - 大風 wind：火計 ×1.25（風助火勢）；
* - 寒冬天氣 winter：糧耗 ×1.2、火計 ×0.8、行軍體耗 ×1.3；
* - 晴 sunny：無額外修正。
* 保證：冬季（season winter）foodMult > 1、雨天 fireMult < 1、霧天 ambushMult > 1。
*/
export function seasonEffects(
season: Season,
weather: WeatherType,
): {
foodMult: number;
fireMult: number;
ambushMult: number;
moveStaminaMult: number;
desc: string;
} {
const base = SEASON_BASE_EFFECTS[season];
let { foodMult, fireMult, ambushMult, moveStaminaMult} = base;
const weatherNotes: Record<WeatherType, string> = {
sunny: '天晴，無額外修正。',
rain: '下雨：火計威力減半，伏兵與行軍都受影響。',
wind: '大風：風助火勢，火計更強。',
fog: '大霧：伏兵最易得手，火計稍弱。',
winter: '寒流來襲：糧耗與行軍體耗再上升。',
};
switch (weather) {
case 'rain':
fireMult *= 0.5;
ambushMult *= 1.1;
foodMult *= 1.05;
moveStaminaMult *= 1.1;
break;
case 'fog':
ambushMult *= 1.3;
fireMult *= 0.9;
break;
case 'wind':
fireMult *= 1.25;
break;
case 'winter':
foodMult *= 1.2;
fireMult *= 0.8;
moveStaminaMult *= 1.3;
break;
case 'sunny':
break;
}
return {
foodMult: round2(foodMult),
fireMult: round2(fireMult),
ambushMult: round2(ambushMult),
moveStaminaMult: round2(moveStaminaMult),
desc: `${SEASON_NAMES[season]}季：${base.desc}${weatherNotes[weather]}`,
};
}

// ---------------------------------------------------------------- 困難 AI 反制

export type HardAiAction = 'combined' | 'partial' | 'stratagem' | 'counter_formation' | 'normal';

/**
* 困難 AI 戰鬥決策（新增邏輯；旗標見 utils/round7 difficultyParams
* hard 的 aiUsesCombined／aiCounterFormation）。
* 簡單／普通：一律 normal，不亂用合擊／計謀／變陣。
* 困難依序判斷（新增門檻）：
* 1. 陣型被玩家剋（getFormationCounterMult < 1）→ counter_formation 先變陣反剋；
* 2. 合擊可用、AI 武將 ≥ 3、且攻擊力 ≥ 玩家防禦力 ×0.8 → combined 合擊破防；
* 3. 有計謀可用、且攻擊力 < 玩家防禦力 → stratagem 先用計謀削弱再打；
* 4. AI 武將 ≥ 2、且攻擊力 ≥ 玩家防禦力 ×1.2（明顯優勢）→ partial
* 部分攻擊收尾，保留合擊冷卻不用浪費；
* 5. 其餘 → normal 普通攻擊。
*/
export function hardAiBattleDecision(input: {
difficulty: Difficulty | undefined;
aiAttackPower: number;
playerDefensePower: number;
aiGeneralCount: number;
combinedReady: boolean;
playerFormation: FormationId;
aiFormation: FormationId;
hasStratagem: boolean;
}): { action: HardAiAction; reason: string} {
if (input.difficulty!== 'hard') {
return { action: 'normal', reason: '非困難難度，AI 照常普通攻擊，不用合擊／計謀／變陣。'};
}
const defense = Math.max(0, input.playerDefensePower);
const attack = Math.max(0, input.aiAttackPower);

if (getFormationCounterMult(input.aiFormation, input.playerFormation) < 1) {
const counter = counterFormationsAgainst(input.playerFormation)[0];
const counterName = counter? FORMATION_COUNTERS[counter].name: '剋制陣型';
return {
action: 'counter_formation',
reason: `困難 AI 發現${FORMATION_COUNTERS[input.aiFormation].name}被${FORMATION_COUNTERS[input.playerFormation].name}剋制，變陣為${counterName}反剋。`,
};
}
if (input.combinedReady && input.aiGeneralCount >= 3 && attack >= defense * 0.8) {
return {
action: 'combined',
reason: '困難 AI 合擊已就緒且武將足夠，發動合擊一口氣破防。',
};
}
if (input.hasStratagem && attack < defense) {
return {
action: 'stratagem',
reason: '困難 AI 攻擊力不足以破防，先施放計謀削弱玩家再進攻。',
};
}
if (input.aiGeneralCount >= 2 && attack >= defense * 1.2) {
return {
action: 'partial',
reason: '困難 AI 佔明顯優勢，用部分攻擊收尾，保留合擊冷卻。',
};
}
return { action: 'normal', reason: '困難 AI 條件未齊（合擊未就緒／無計謀／陣型不劣），普通攻擊。'};
}
