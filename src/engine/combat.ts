import { techAttackMult, techDefenseMult } from '../data/round14';
import { levelStatBonus } from '../data/round16';
import { EQUIPMENT_MAP, GENERAL_BONDS } from '../data/equipment';
import { getFormationCounterMult } from '../data/formations';
import { TERRAIN_INFO, UNIT_COUNTER_MATRIX, UNIT_MAP } from '../data/units';
import { navalModifier } from '../utils/round7';
import { battleConditionMods } from '../utils/round19';
import {
  BattleState,
  BattleUnit,
  FormationId,
  GeneralStats,
  TerrainType,
  UnitCategory,
} from '../types/game';

export function manhattan(x1: number, y1: number, x2: number, y2: number): number {
  return Math.abs(x1 - x2) + Math.abs(y1 - y2);
}

export function getEffectiveStats(unit: BattleUnit, allUnits: BattleUnit[]): GeneralStats {
  const s: GeneralStats = { ...unit.stats };
  // 第十六輪等級加成：武／統／智 +(level-1)*0.3（上限 +29，Lv99），攻防計謀都吃
  const lvBonus = levelStatBonus(unit.level ?? 1);
  if (lvBonus > 0) { s.wu += lvBonus; s.tong += lvBonus; s.zhi += lvBonus; }
  // Equipment bonuses
  for (const eqId of [unit.equipment.weapon, unit.equipment.horse, unit.equipment.book]) {
    if (!eqId) continue;
    const eq = EQUIPMENT_MAP[eqId];
    if (!eq) continue;
    if (eq.statBonus.wu) s.wu += eq.statBonus.wu;
    if (eq.statBonus.tong) s.tong += eq.statBonus.tong;
    if (eq.statBonus.zhi) s.zhi += eq.statBonus.zhi;
    if (eq.statBonus.zheng) s.zheng += eq.statBonus.zheng;
    if (eq.statBonus.mei) s.mei += eq.statBonus.mei;
  }

  // Active bonds among living allies on battlefield
  const allyIds = new Set(
    allUnits.filter((u) => u.side === unit.side && u.troops > 0).map((u) => u.generalId)
  );
  for (const bond of GENERAL_BONDS) {
    if (!bond.generalIds.includes(unit.generalId)) continue;
    const present = bond.generalIds.filter((id) => allyIds.has(id)).length;
    if (present >= bond.minCount) {
      if (bond.id === 'five_tigers') s.wu += 8;
      if (bond.id === 'wolong_fengchu') s.zhi += 8;
      if (bond.id === 'five_wei') s.tong += 8;
    }
  }

  // Fatigue tier stat scaling
  const stamPct = unit.maxStamina > 0 ? unit.stamina / unit.maxStamina : 0;
  if (stamPct < 0.4) {
    s.wu = Math.round(s.wu * 0.65);
    s.tong = Math.round(s.tong * 0.65);
    s.zhi = Math.round(s.zhi * 0.65);
  } else if (stamPct < 0.8 && stamPct >= 0.4) {
    s.wu = Math.round(s.wu * 0.85);
    s.tong = Math.round(s.tong * 0.85);
    s.zhi = Math.round(s.zhi * 0.85);
  }

  return s;
}

export function hasActiveBond(unit: BattleUnit, allUnits: BattleUnit[], bondId: string): boolean {
  const bond = GENERAL_BONDS.find((b) => b.id === bondId);
  if (!bond || !bond.generalIds.includes(unit.generalId)) return false;
  const allyIds = new Set(
    allUnits.filter((u) => u.side === unit.side && u.troops > 0).map((u) => u.generalId)
  );
  return bond.generalIds.filter((id) => allyIds.has(id)).length >= bond.minCount;
}

export function getStaminaDamageFactor(unit: BattleUnit): number {
  const pct = unit.maxStamina > 0 ? unit.stamina / unit.maxStamina : 0;
  if (pct >= 0.8) return 1.05;
  if (pct >= 0.4) return 0.85;
  if (pct > 0) return 0.65;
  return 0.5;
}

export function getMoraleAttackFactor(unit: BattleUnit): number {
  if (unit.morale >= 80) return 1.1;
  return 1.0;
}

export function getMoraleDefenseFactor(unit: BattleUnit): number {
  if (unit.morale < 30 && unit.unitId !== 't3_qingzhou') return 0.8;
  return 1.0;
}

// 對稱克制倍率後備表：資料組的 UNIT_COUNTER_MATRIX 優先讀表，此表只補矩陣缺漏，
// 數值與矩陣一致（順克 1.25 ↔ 逆克 0.8、騎打攻城 1.4 ↔ 0.71），不留舊的不對稱數字。
const COUNTER_FALLBACK: Partial<Record<UnitCategory, Partial<Record<UnitCategory, number>>>> = {
  cavalry: { archer: 1.25, infantry: 0.8, siege: 1.4 },
  archer: { infantry: 1.25, cavalry: 0.8 },
  infantry: { cavalry: 1.25, archer: 0.8 },
  siege: { cavalry: 0.71 },
};

export function getCounterMultiplier(
  atkCat: UnitCategory,
  defCat: UnitCategory,
  atkUnitId: string,
  defUnitId: string
): number {
  // 讀 src/data/units.ts 的 UNIT_COUNTER_MATRIX（key 是兵種分類字串，值是對稱倍率）；
  // 矩陣缺漏的組合才用上面與矩陣同值的新對稱表補，舊表（逆克 0.85）已刪除。
  const matrix = UNIT_COUNTER_MATRIX as unknown as
    | Partial<Record<UnitCategory, Partial<Record<UnitCategory, number>>>>
    | undefined;
  let mult = matrix?.[atkCat]?.[defCat] ?? COUNTER_FALLBACK[atkCat]?.[defCat] ?? 1.0;

  // 反騎兵加成
  const atkDef = UNIT_MAP[atkUnitId];
  if (defCat === 'cavalry' && atkDef?.antiCavBonus) {
    mult *= 1 + atkDef.antiCavBonus;
  }

  // 藤甲兵／象兵 物理傷 ×0.50
  const defDef = UNIT_MAP[defUnitId];
  if (defDef?.physicalResist) {
    mult *= defDef.physicalResist;
  }

  return mult;
}

export function getFormationAttackMult(
  formation: FormationId,
  category: UnitCategory,
  hasSunzi: boolean,
  isFlanking: boolean
): number {
  const boost = hasSunzi ? 1.5 : 1.0;
  if (formation === 'fengshi' && category === 'cavalry') return 1 + 0.25 * boost;
  if (formation === 'heyi' && isFlanking) return 1 + 0.2 * boost;
  if (formation === 'changshe') return 0.9;
  // 八陣補齊：八卦攻 1.05、雁行攻 1.15、錐行攻 1.1（孫子兵法加成比照其他陣形）
  if (formation === 'bagua') return 1 + 0.05 * boost;
  if (formation === 'yanxing') return 1 + 0.15 * boost;
  if (formation === 'zhuixing') return 1 + 0.1 * boost;
  return 1.0;
}

export function getFormationDefenseMult(
  formation: FormationId,
  category: UnitCategory,
  hasSunzi: boolean
): number {
  const boost = hasSunzi ? 1.5 : 1.0;
  if (formation === 'yulin' && category === 'infantry') return 1 + 0.2 * boost;
  if (formation === 'fangyuan') return 1 + 0.3 * boost;
  if (formation === 'changshe') return 0.9;
  if (formation === 'fengshi') return 0.85;
  // 八陣補齊：八卦防 1.15；雁行／錐行防 1.0（無加成，寫明以免以為漏寫）
  if (formation === 'bagua') return 1 + 0.15 * boost;
  if (formation === 'yanxing') return 1.0;
  if (formation === 'zhuixing') return 1.0;
  return 1.0;
}

/**
 * 合擊防禦點（共用公式）：戰鬥中全體／部分攻擊預覽與進攻選擇視窗的
 * 目標城防禦力都用這一份，兩處數字才對得起來。
 * ＝兵力÷1000 × 兵種防禦 ×（50＋統率×0.5）÷100 × 地形防禦 × 陣型防禦 × 士氣 × 水戰。
 * tong 要傳有效統率（裝備／羈絆／疲勞後，見 getEffectiveStats）。
 */
export function combinedDefensePointsFor(params: {
  troops: number;
  unitId: string;
  tong: number;
  formation: FormationId;
  terrain: TerrainType;
  morale: number;
  hasSunzi: boolean;
  isNavalBattle: boolean;
}): number {
  const def = UNIT_MAP[params.unitId];
  if (!def) return 0;
  let terrainBonus = TERRAIN_INFO[params.terrain].defBonus;
  if (params.terrain === 'water' && def.category === 'navy') terrainBonus = 0.3;
  let naval = 1;
  if ((params.isNavalBattle || params.terrain === 'water') && def.category === 'navy') naval = 1.1;
  const moraleFactor =
    params.morale < 30 && params.unitId !== 't3_qingzhou' ? 0.8 : 1.0;
  return (
    (params.troops / 1000) *
    def.def *
    ((50 + params.tong * 0.5) / 100) *
    (1 + terrainBonus) *
    getFormationDefenseMult(params.formation, def.category, params.hasSunzi) *
    moraleFactor *
    naval
  );
}

export function getUnitMoveRange(unit: BattleUnit): number {
  const uDef = UNIT_MAP[unit.unitId];
  if (!uDef) return 3;
  let move = uDef.move;
  if (unit.formation === 'changshe') move += 2;
  if (unit.formation === 'fangyuan') move -= 1;
  if (unit.equipment.horse) {
    move += EQUIPMENT_MAP[unit.equipment.horse]?.moveBonus || 0;
  }
  const stamPct = unit.maxStamina > 0 ? unit.stamina / unit.maxStamina : 0;
  if (stamPct < 0.4) move -= 2;
  else if (stamPct < 0.8) move -= 1;

  if (unit.status.slowedTurns > 0) move = Math.max(1, Math.floor(move * 0.5));
  if (unit.status.chainedTurns > 0) return 0;
  return Math.max(1, move + (unit.extraMoveTiles || 0)); // 第十四輪強行急行軍 +3
}

export function getUnitAttackRange(unit: BattleUnit, terrain: TerrainType): { min: number; max: number } {
  const uDef = UNIT_MAP[unit.unitId];
  if (!uDef) return { min: 1, max: 1 };
  let max = uDef.rangeMax;
  if (uDef.category === 'archer' && unit.formation === 'yanxing') max += 1;
  if (uDef.category === 'archer' && terrain === 'wall' && unit.side === 'defender') max += 1;
  return { min: uDef.rangeMin, max };
}

export function getTileMoveCost(
  terrain: TerrainType,
  unit: BattleUnit,
  gateBreached: boolean,
  elevationDiff = 0 // 第五輪：上坡（目的地比現在高）多耗 1 移動力，下坡不加
): number {
  const uDef = UNIT_MAP[unit.unitId];
  if (!uDef) return 1;
  if (terrain === 'wall') {
    if (unit.side === 'defender' || uDef.category === 'siege') return 1;
    if (gateBreached) return 1;
    return 99;
  }
  let cost = 1;
  if (terrain === 'water') {
    cost = uDef.category === 'navy' ? 1 : 3;
  } else if (terrain === 'forest') {
    cost = uDef.isWudang ? 1 : 2;
  } else if (terrain === 'mountain') {
    if (uDef.isWudang) cost = 1;
    else if (uDef.category === 'cavalry') cost = 3;
    else cost = 2;
  }
  if (elevationDiff > 0) cost += elevationDiff; // 上坡更費力
  return cost;
}

export function getReachableTiles(state: BattleState, unit: BattleUnit): Set<string> {
  const maxMove = Math.max(1, getUnitMoveRange(unit) + battleConditionMods(state.weather, state.night).moveDelta); // 第十九輪寒冬雪地移動-1
  const reachable = new Set<string>();
  if (maxMove <= 0 || unit.status.confusedTurns > 0 || unit.status.chainedTurns > 0) {
    return reachable;
  }

  const gateBreached = state.gateHp <= 0;
  const distMap = new Map<string, number>();
  const queue: { x: number; y: number; cost: number }[] = [{ x: unit.x, y: unit.y, cost: 0 }];
  distMap.set(`${unit.x},${unit.y}`, 0);

  const occupiedByEnemy = new Set<string>();
  const occupiedByAny = new Set<string>();
  for (const u of state.units) {
    if (u.troops <= 0 || u.id === unit.id) continue;
    occupiedByAny.add(`${u.x},${u.y}`);
    if (u.side !== unit.side && !u.status.hidden) {
      occupiedByEnemy.add(`${u.x},${u.y}`);
    }
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift()!;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= state.gridSize || ny >= state.gridSize) continue;
      const key = `${nx},${ny}`;
      if (occupiedByEnemy.has(key)) continue;

      const stepCost = getTileMoveCost(
        state.terrain[ny][nx],
        unit,
        gateBreached,
        // 第五輪：上坡多耗移動力（目的地高度 - 現在高度，只算正的）
        Math.max(0, (state.elevation?.[ny]?.[nx] ?? 0) - (state.elevation?.[cur.y]?.[cur.x] ?? 0))
      );
      if (stepCost >= 99) continue;
      const nextCost = cur.cost + stepCost;
      if (nextCost > maxMove) continue;

      const prevBest = distMap.get(key);
      if (prevBest === undefined || nextCost < prevBest) {
        distMap.set(key, nextCost);
        if (!occupiedByAny.has(key)) {
          reachable.add(key);
        }
        // Check enemy ZoC unless 錐行陣
        const adjacentToEnemy =
          unit.formation !== 'zhuixing' &&
          dirs.some(([ex, ey]) => occupiedByEnemy.has(`${nx + ex},${ny + ey}`));
        if (!adjacentToEnemy) {
          queue.push({ x: nx, y: ny, cost: nextCost });
        }
      }
    }
  }
  return reachable;
}

export function calculatePhysicalDamage(
  state: BattleState,
  attacker: BattleUnit,
  defender: BattleUnit,
  movedTiles = 0
): { damage: number; isCrit: boolean } {
  const atkDef = UNIT_MAP[attacker.unitId];
  const defDef = UNIT_MAP[defender.unitId];
  if (!atkDef || !defDef) return { damage: 0, isCrit: false };
  const atkStats = getEffectiveStats(attacker, state.units);
  const defStats = getEffectiveStats(defender, state.units);
  const atkTerrain = state.terrain[attacker.y][attacker.x];
  const defTerrain = state.terrain[defender.y][defender.x];

  // Terrain defense bonus
  let terrainDefBonus = TERRAIN_INFO[defTerrain].defBonus;
  if (defTerrain === 'water' && defDef.category === 'navy') {
    terrainDefBonus = 0.3;
  }

  // Armor ignore (強弩兵, 先登死士, 丈八蛇矛, 青釭劍)
  let ignoreDef = atkDef.ignoreDefRatio || 0;
  if (attacker.equipment.weapon === 'zhangba' || attacker.equipment.weapon === 'qinggang') {
    ignoreDef = Math.min(0.6, ignoreDef + 0.25);
  }

  // Defender defense debuff
  const defDebuff = defender.status.defDebuffTurns > 0 ? defender.status.defDebuffRatio : 0;

  // Flanking check (2+ attackers adjacent to defender)
  const adjacentAllies = state.units.filter(
    (u) =>
      u.side === attacker.side &&
      u.troops > 0 &&
      manhattan(u.x, u.y, defender.x, defender.y) === 1
  ).length;
  const isFlanking = adjacentAllies >= 2;

  const atkFormationMult = getFormationAttackMult(
    attacker.formation,
    atkDef.category,
    attacker.equipment.book === 'sunzi',
    isFlanking
  );
  const defFormationMult = getFormationDefenseMult(
    defender.formation,
    defDef.category,
    defender.equipment.book === 'sunzi'
  );

  // Core GDD Formula:
  // (兵力^0.75 × 兵種基礎攻 × (1 + (統率×0.6 + 武力×0.4)/100))
  // / (防禦方兵種基礎防 × (1 + 防禦方統率/100) × (1 + 地形防禦加成))
  const numerator =
    Math.pow(Math.max(1, attacker.troops), 0.75) *
    atkDef.atk *
    (1 + (atkStats.tong * 0.6 + atkStats.wu * 0.4) / 100);

  let effectiveDef =
    defDef.def *
    (1 + defStats.tong / 100) *
    (1 + terrainDefBonus) *
    defFormationMult *
    getMoraleDefenseFactor(defender) *
    Math.max(0.3, 1 - ignoreDef - defDebuff);

  // 陷陣營 <50% HP def +25%
  if (defender.unitId === 't3_xianzhen' && defender.troops < defender.maxTroops * 0.5) {
    effectiveDef *= 1.25;
  }

  // 第八輪傷害調降：倍率 1.8→1.0。線上實測守軍一擊把劉備 0.24萬打到剩 0.04萬
  // （2044 傷），單隊幾乎被打殘；倍率降回 1.0 後同條件約 1100 傷，
  // 再加下方「單次普攻上限＝目標目前兵力 35%」封頂（2400 兵最多挨 840），
  // 一擊不會打殘整隊，要打多回合才分勝負。殘兵 ≤1200 時允許收尾擊破。
  let raw = numerator / Math.max(10, effectiveDef);

  // Counter multiplier
  raw *= getCounterMultiplier(atkDef.category, defDef.category, attacker.unitId, defender.unitId);

  // Formation, morale（體力懲罰只在 getEffectiveStats 的屬性裡算一次，#43：不再重複乘 getStaminaDamageFactor）
  raw *= atkFormationMult;
  // 第六輪：陣剋陣——讀 data/formations.ts 的相剋表（剋 1.25／被剋 0.8／無關 1.0）
  raw *= getFormationCounterMult(attacker.formation, defender.formation);
  // 第六輪：圍攻加成——攻方多面圍攻時傷害提升（守方被圍，倍率見 BattleState.encirclementMult）
  if (attacker.side === 'attacker' && (state.encirclementMult ?? 1) > 1) {
    raw *= state.encirclementMult;
  }
  raw *= getMoraleAttackFactor(attacker);

  // Water modifiers（第七輪水戰：船隻、順風逆風、火船；navalModifier 保留水軍1.3/非水軍0.8基準）
  if (atkTerrain === 'water' || defTerrain === 'water') {
    raw *= navalModifier({
      isNavy: atkDef.category === 'navy',
      terrain: atkTerrain,
      wind: state.windDirection ?? 'calm',
      movingEast: defender.x >= attacker.x,
      fireShip: attacker.status.burnTurns > 0 || defender.status.burnTurns > 0,
    }).damageMult;
  } else if (atkDef.category === 'navy') {
    raw *= 0.85;
  }

  // 攻擊方地形加成：森林攻擊方 1.1、山地攻擊方 1.1（與下方高打低 1.15 可疊加）；水域維持原樣
  if (atkTerrain === 'forest') raw *= 1.1;
  if (atkTerrain === 'mountain') raw *= 1.1;

  // High ground：第五輪看每格高度（elevation），不只看是不是山地。
  // 攻方比守方高 1 級 +15%，高 2 級 +25%；舊存檔／舊測試沒有 elevation 時退回山地判定。
  const atkElev = state.elevation?.[attacker.y]?.[attacker.x] ?? (atkTerrain === 'mountain' ? 2 : 0);
  const defElev = state.elevation?.[defender.y]?.[defender.x] ?? (defTerrain === 'mountain' ? 2 : 0);
  if (atkElev > defElev) {
    raw *= atkElev - defElev >= 2 ? 1.25 : 1.15;
  } else if (atkTerrain === 'mountain' && defTerrain !== 'mountain') {
    raw *= 1.15;
  }

  // Short bow melee penalty -30%
  const dist = manhattan(attacker.x, attacker.y, defender.x, defender.y);
  if (attacker.unitId === 't1_short_bow' && dist === 1) {
    raw *= 0.7;
  }

  // 重裝鐵騎 charge +8% per tile
  if (attacker.unitId === 't2_iron_cav' && movedTiles > 0) {
    raw *= 1 + movedTiles * 0.08;
  }

  // 絕影 ranged -25%
  if (defender.equipment.horse === 'jueying' && dist > 1) {
    raw *= 0.75;
  }

  // 桃園三結義 flanking +15%
  if (isFlanking && hasActiveBond(attacker, state.units, 'taoyuan')) {
    raw *= 1.15;
  }

  // 郭嘉 confusion vulnerability +20%（註解為準，#2：原程式只 ×1.1）
  if (defender.status.confusedTurns > 0) {
    raw *= 1.2;
  }

  // Crit chance
  let critChance = attacker.stamina / attacker.maxStamina >= 0.8 ? 0.1 : 0.05;
  if (atkDef.isWudang) critChance += 0.2;
  // 苦肉計／背水一戰：下次普攻必定暴擊（#52：普攻本無命中判定，「必中」以必暴擊體現；計謀必中維持原樣走 calculateStratagemChance）
  if (attacker.status.kuroActive) critChance = 1.0;

  const isCrit = Math.random() < critChance;
  if (isCrit) raw *= 1.4;

  // 草船借箭 mitigation vs archer
  if (defender.status.caochuanActive && (atkDef.category === 'archer' || dist > 1)) {
    raw *= 0.2;
  }

  // 第十四輪：科技/副將/狀態/工事減傷
  raw *= techAttackMult(state.techLevels?.[attacker.side], atkDef.category);
  raw *= techDefenseMult(state.techLevels?.[defender.side]);
  if (attacker.deputy) raw *= 1 + Math.min(0.15, (attacker.deputy.stats.wu + attacker.deputy.stats.tong) / 2000);
  if ((attacker.status.woundedTurns || 0) > 0) raw *= 0.85;
  if ((attacker.status.aweTurns || 0) > 0) raw *= 1.12;
  if ((defender.status.woundedTurns || 0) > 0) raw *= 1.12;
  if ((defender.status.aweTurns || 0) > 0) raw *= 0.9;
  const fortOnDef = (state.fortifications || []).find((f) => f.hp > 0 && f.side === defender.side && f.x === defender.x && f.y === defender.y);
  if (fortOnDef?.kind === 'camp') raw *= 0.7;
  if (fortOnDef?.kind === 'earthwork') raw *= 0.6;
  if (fortOnDef?.kind === 'trench') raw *= 0.65; // 第十九輪壕溝減傷 35%
  // 第十九輪夜戰／大霧遠程修正
  if (dist > 1) raw *= battleConditionMods(state.weather, state.night).rangedMult;
  const cap = Math.max(Math.round(defender.troops * 0.35), Math.min(defender.troops, 600)); // 2400 兵上限 840，殘兵 ≤600 可被收尾
  return { damage: Math.max(1, Math.min(Math.round(raw), cap)), isCrit };
}

export function calculateStratagemChance(
  caster: BattleUnit,
  target: BattleUnit,
  allUnits: BattleUnit[],
  stratagemId: string
): { successRate: number; seeThroughRate: number } {
  const cStats = getEffectiveStats(caster, allUnits);
  const tStats = getEffectiveStats(target, allUnits);

  // 計謀基礎成功率 = clamp(10%, 95%, 50% + (施法者智力 - 目標智力) × 1.5%)
  let successRate = Math.min(0.95, Math.max(0.1, 0.5 + (cStats.zhi - tStats.zhi) * 0.015));

  // Signature bonuses
  if (stratagemId === 'empty_fort' && caster.generalId === 'zhugeliang') {
    successRate = Math.min(0.98, successRate + 0.3);
  }
  if (
    stratagemId === 'beauty_trap' &&
    ['diaochan', 'wangyun', 'xiaoqiao', 'daqiao'].includes(caster.generalId) &&
    tStats.wu >= 85
  ) {
    successRate = Math.min(0.98, successRate * 2);
  }
  if (caster.status.kuroActive) {
    return { successRate: 1.0, seeThroughRate: 0 };
  }

  // 識破機率 = max(0%, (目標智力 - 施法者智力) × 1.2%)
  let seeThroughRate = Math.max(0, (tStats.zhi - cStats.zhi) * 0.012);
  if (target.generalId === 'simayi') seeThroughRate += 0.25;
  if (target.formation === 'bagua') seeThroughRate += 0.25;
  if (target.formation === 'fangyuan') seeThroughRate += 0.15;
  if (target.equipment.book === 'mengde') seeThroughRate += 0.15;
  if ((caster.generalId === 'guojia' || caster.generalId === 'fazheng') && stratagemId === 'confuse') {
    seeThroughRate = Math.max(0, seeThroughRate - 0.15);
  }
  if (caster.generalId === 'guanyu' && stratagemId === 'water_attack') {
    seeThroughRate *= 0.5;
  }
  // 水攻荀攸加成：signatureDesc「關羽／荀攸：無視 50% 識破＋武力額外增傷」兩人共用，荀攸比照關羽
  if (caster.generalId === 'xunyou' && stratagemId === 'water_attack') {
    seeThroughRate *= 0.5;
  }

  return {
    successRate,
    seeThroughRate: Math.min(0.85, seeThroughRate),
  };
}
