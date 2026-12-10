import { STRATAGEM_MAP } from '../data/stratagems';
import { UNIT_MAP } from '../data/units';
import {
  BattleState,
  BattleUnit,
  DefensePreset,
  DuelMove,
  DuelState,
  FactionId,
  FormationId,
  GameMode,
  General,
  MapNode,
  TerrainType,
  WeatherType,
} from '../types/game';
import {
  calculatePhysicalDamage,
  calculateStratagemChance,
  getEffectiveStats,
  getReachableTiles,
  getUnitAttackRange,
  hasActiveBond,
  manhattan,
} from './combat';

export function generateBattleTerrain(
  gridSize: 8 | 10,
  isSiege: boolean,
  theme: 'plain' | 'river' | 'mountain' | 'siege' = 'plain'
): TerrainType[][] {
  const grid: TerrainType[][] = Array.from({ length: gridSize }, () =>
    Array.from({ length: gridSize }, () => 'plain' as TerrainType)
  );

  if (isSiege) {
    // Column 6 is the city wall/gate line in 10x10 siege
    const wallCol = gridSize - 4;
    for (let y = 0; y < gridSize; y++) {
      grid[y][wallCol] = 'wall';
    }
    // Some tactical forests/mountains outside wall
    grid[1][2] = 'forest';
    grid[2][2] = 'forest';
    grid[gridSize - 2][3] = 'mountain';
    grid[gridSize - 3][3] = 'forest';
    grid[4][3] = 'plain';
    grid[5][3] = 'plain';
    return grid;
  }

  // 8x8 Field Battle terrain by theme
  if (theme === 'river') {
    for (let y = 0; y < gridSize; y++) {
      grid[y][3] = y === 2 || y === 5 ? 'plain' : 'water';
      grid[y][4] = y === 2 || y === 5 ? 'plain' : 'water';
    }
    grid[1][1] = 'forest';
    grid[6][6] = 'forest';
  } else if (theme === 'mountain') {
    const mts = [
      [2, 1], [2, 2], [3, 2], [5, 4], [5, 5], [4, 6], [1, 5], [6, 2],
    ];
    for (const [x, y] of mts) {
      if (y < gridSize && x < gridSize) grid[y][x] = 'mountain';
    }
    grid[3][4] = 'forest';
    grid[4][3] = 'forest';
  } else {
    // Balanced plain + forests + hills + pond
    const forests = [[2, 2], [2, 3], [5, 4], [5, 5], [3, 6]];
    const mountains = [[4, 1], [3, 4], [6, 2]];
    const waters = [[4, 5], [4, 6]];
    for (const [x, y] of forests) grid[y][x] = 'forest';
    for (const [x, y] of mountains) grid[y][x] = 'mountain';
    for (const [x, y] of waters) grid[y][x] = 'water';
  }
  return grid;
}

export interface BattleArmyMember {
  general: General;
  unitId: string;
  troops: number;
  formation?: FormationId;
  x?: number;
  y?: number;
}

function makeBattleUnit(
  side: 'attacker' | 'defender',
  faction: FactionId,
  m: BattleArmyMember,
  x: number,
  y: number,
  idx: number
): BattleUnit {
  return {
    id: `${side}_${m.general.id}_${idx}`,
    side,
    faction,
    generalId: m.general.id,
    generalName: m.general.name,
    stats: { ...m.general.stats },
    stamina: m.general.stamina,
    maxStamina: m.general.maxStamina,
    morale: 85,
    unitId: m.unitId,
    troops: Math.max(100, Math.round(m.troops)),
    maxTroops: Math.max(100, Math.round(m.troops)),
    x,
    y,
    formation: m.formation || 'yulin',
    moved: false,
    acted: false,
    status: {
      confusedTurns: 0,
      tauntedById: null,
      slowedTurns: 0,
      burnTurns: 0,
      chainedTurns: 0,
      defDebuffTurns: 0,
      defDebuffRatio: 0,
      hidden: false,
      kuroActive: false,
      caochuanActive: false,
      noRetreatTurns: 0,
      noCounterTurns: 0,
      immuneControlUsed: false,
      diluUsed: false,
    },
    cooldowns: {},
    equippedStratagems: [...m.general.equippedStratagems],
    equipment: { ...m.general.equipment },
    rank: m.general.rank,
  };
}

export function createBattleState(params: {
  mode: GameMode;
  node: MapNode;
  attackerFaction: FactionId;
  defenderFaction: FactionId;
  attackers: BattleArmyMember[];
  defenders: BattleArmyMember[];
  weather: WeatherType;
  isAutoAttacker: boolean;
  isAutoDefender: boolean;
  defensePreset?: DefensePreset;
}): BattleState {
  const isSiege = params.node.type === 'city' || params.node.type === 'pass';
  const gridSize: 8 | 10 = isSiege ? 10 : 8;
  const terrain = generateBattleTerrain(gridSize, isSiege, params.node.battlefieldTheme);

  const units: BattleUnit[] = [];
  params.attackers.forEach((a, idx) => {
    const x = a.x ?? 1;
    const y = a.y ?? Math.min(gridSize - 2, 2 + idx * 2);
    units.push(makeBattleUnit('attacker', params.attackerFaction, a, x, y, idx));
  });

  const presetPositions = params.defensePreset?.gridPositions || [];
  params.defenders.forEach((d, idx) => {
    const custom = presetPositions.find((p) => p.generalId === d.general.id);
    const defaultX = isSiege ? gridSize - 3 : gridSize - 2;
    const defaultY = Math.min(gridSize - 2, 2 + idx * 2);
    const x = custom ? Math.max(0, Math.min(gridSize - 1, custom.x)) : defaultX;
    const y = custom ? Math.max(0, Math.min(gridSize - 1, custom.y)) : defaultY;
    units.push(makeBattleUnit('defender', params.defenderFaction, d, x, y, idx));
  });

  // 爪黃飛電 aura: surrounding allies +10 morale
  for (const u of units) {
    if (u.equipment.horse === 'zhuahuang') {
      for (const ally of units) {
        if (ally.side === u.side && manhattan(u.x, u.y, ally.x, ally.y) <= 2) {
          ally.morale = Math.min(100, ally.morale + 10);
        }
      }
    }
  }

  return {
    id: `battle_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    mode: params.mode,
    targetNodeId: params.node.id,
    targetNodeName: params.node.name,
    isSiege,
    gridSize,
    terrain,
    turn: 1,
    activeSide: 'attacker',
    weather: params.weather,
    eastWindTurns: 0,
    gateHp: isSiege ? params.node.gateHp : 0,
    maxGateHp: isSiege ? params.node.maxGateHp : 0,
    wallHp: isSiege ? params.node.wallHp : 0,
    maxWallHp: isSiege ? params.node.maxWallHp : 0,
    units,
    selectedUnitId: units.find((u) => u.side === 'attacker')?.id || null,
    attackerFaction: params.attackerFaction,
    defenderFaction: params.defenderFaction,
    defenderAiPolicy: params.defensePreset?.aiPolicy || 'hold',
    defenderAllowDuel: params.defensePreset?.allowDuel ?? true,
    defenderTriggers: params.defensePreset?.stratagemTriggers || [],
    isAutoDefender: params.isAutoDefender,
    isAutoAttacker: params.isAutoAttacker,
    logs: [
      `【開戰】${params.node.name}（${isSiege ? '10×10 攻城戰' : '8×8 野戰'}）`,
    ],
    duel: null,
    finished: false,
    winner: null,
  };
}

function applyTroopDamage(unit: BattleUnit, dmg: number, logs: string[]): number {
  const actual = Math.min(unit.troops, Math.max(0, Math.round(dmg)));
  unit.troops -= actual;
  if (unit.troops <= 0 && unit.equipment.horse === 'dilu' && !unit.status.diluUsed) {
    unit.troops = 1;
    unit.status.diluUsed = true;
    logs.push(`【的盧】${unit.generalName} 致命傷保留 1 兵突圍！`);
  }
  return actual;
}

function changeMorale(unit: BattleUnit, delta: number, allUnits: BattleUnit[]) {
  if (delta < 0 && hasActiveBond(unit, allUnits, 'taoyuan')) return;
  unit.morale = Math.max(0, Math.min(100, unit.morale + delta));
}

export function checkBattleFinished(state: BattleState): BattleState {
  const atkAlive = state.units.some((u) => u.side === 'attacker' && u.troops > 0);
  const defAlive = state.units.some((u) => u.side === 'defender' && u.troops > 0);
  if (!atkAlive || !defAlive) {
    const winner: 'attacker' | 'defender' = atkAlive ? 'attacker' : 'defender';
    const attackerLosses = state.units
      .filter((u) => u.side === 'attacker')
      .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);
    const defenderLosses = state.units
      .filter((u) => u.side === 'defender')
      .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);

    // Capture chance for defeated generals (low stamina +40% capture rate)
    const capturedGeneralIds: string[] = [];
    for (const u of state.units) {
      if (u.side !== winner && u.troops <= 0) {
        const stamPct = u.stamina / u.maxStamina;
        const capChance = 0.15 + (stamPct < 0.4 ? 0.4 : 0);
        if (Math.random() < capChance && !u.generalId.startsWith('militia_')) {
          capturedGeneralIds.push(u.generalId);
        }
      }
    }

    state.finished = true;
    state.winner = winner;
    state.summary = {
      attackerLosses,
      defenderLosses,
      capturedGeneralIds,
      goldLooted: winner === 'attacker' ? 200 : 100,
    };
    state.logs.push(
      winner === 'attacker'
        ? `【戰報】攻方獲勝！奪下 ${state.targetNodeName}。`
        : `【戰報】守方成功擊退敵軍，守住 ${state.targetNodeName}。`
    );
  }
  return state;
}

export function moveBattleUnit(
  prev: BattleState,
  unitId: string,
  tx: number,
  ty: number
): BattleState {
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || unit.moved || unit.troops <= 0 || unit.side !== state.activeSide) return prev;
  const reachable = getReachableTiles(state, unit);
  if (!reachable.has(`${tx},${ty}`)) return prev;

  unit.x = tx;
  unit.y = ty;
  unit.moved = true;

  // Trigger adjacent enemy ambush (伏兵)
  for (const enemy of state.units) {
    if (enemy.side !== unit.side && enemy.troops > 0 && enemy.status.hidden) {
      if (manhattan(unit.x, unit.y, enemy.x, enemy.y) <= 1) {
        enemy.status.hidden = false;
        const mult =
          enemy.generalId === 'xiahouyuan' || enemy.generalId === 'jiangwei' ? 1.6 : 1.3;
        const fogBonus = state.weather === 'fog' ? 1.25 : 1.0;
        const base = calculatePhysicalDamage(state, enemy, unit).damage;
        const dmg = Math.round(base * mult * fogBonus);
        applyTroopDamage(unit, dmg, state.logs);
        unit.status.confusedTurns = Math.max(unit.status.confusedTurns, 1);
        unit.acted = true;
        state.logs.push(`【伏兵觸發】${enemy.generalName} 突襲 ${unit.generalName}，造成 ${dmg} 傷並混亂！`);
      }
    }
  }

  // Bagua formation check: enemy entering adjacent to bagua general 25% confuse
  for (const enemy of state.units) {
    if (enemy.side !== unit.side && enemy.troops > 0 && enemy.formation === 'bagua') {
      if (manhattan(unit.x, unit.y, enemy.x, enemy.y) <= 1 && Math.random() < 0.25) {
        if (unit.unitId === 't3_baier' && !unit.status.immuneControlUsed) {
          unit.status.immuneControlUsed = true;
          state.logs.push(`【白毦兵】${unit.generalName} 免疫八卦陣混亂！`);
        } else {
          unit.status.confusedTurns = 1;
          state.logs.push(`【八卦陣】${unit.generalName} 誤入 ${enemy.generalName} 八卦陣，陷入混亂！`);
        }
      }
    }
  }

  return checkBattleFinished(state);
}

export function attackGateOrWall(prev: BattleState, unitId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || unit.acted || unit.troops <= 0 || unit.side !== 'attacker' || !state.isSiege) {
    return prev;
  }
  const wallCol = state.gridSize - 4;
  const distToWall = Math.abs(wallCol - unit.x);
  const range = getUnitAttackRange(unit, state.terrain[unit.y][unit.x]);
  if (distToWall > range.max) return prev;

  const uDef = UNIT_MAP[unit.unitId];
  const siegeMult = uDef.siegeMult || 1.0;
  const dmg = Math.round(Math.pow(unit.troops, 0.72) * uDef.atk * 0.14 * siegeMult);

  unit.stamina = Math.max(0, unit.stamina - 3);
  unit.acted = true;

  if (state.gateHp > 0) {
    state.gateHp = Math.max(0, state.gateHp - dmg);
    state.logs.push(
      `【攻城】${unit.generalName} 猛攻城門造成 ${dmg} 傷害（城門剩餘 ${state.gateHp}）`
    );
    if (state.gateHp === 0) {
      state.logs.push(`【破門】${state.targetNodeName} 城門已破，攻方可直入城內！`);
    }
  } else if (state.wallHp > 0) {
    state.wallHp = Math.max(0, state.wallHp - dmg);
    state.logs.push(
      `【攻城】${unit.generalName} 轟擊城牆造成 ${dmg} 傷害（城牆剩餘 ${state.wallHp}）`
    );
  }
  return state;
}

export function attackBattleUnit(
  prev: BattleState,
  attackerId: string,
  targetId: string
): BattleState {
  const state: BattleState = structuredClone(prev);
  const atk = state.units.find((u) => u.id === attackerId);
  const def = state.units.find((u) => u.id === targetId);
  if (!atk || !def || atk.acted || atk.troops <= 0 || def.troops <= 0) return prev;
  if (atk.side !== state.activeSide || atk.side === def.side) return prev;

  const dist = manhattan(atk.x, atk.y, def.x, def.y);
  const range = getUnitAttackRange(atk, state.terrain[atk.y][atk.x]);
  if (dist < range.min || dist > range.max) return prev;

  const atkDef = UNIT_MAP[atk.unitId];
  atk.stamina = Math.max(0, atk.stamina - 3);
  atk.status.hidden = false;

  const shots = atkDef.isDoubleShot ? 2 : 1;
  let totalDmg = 0;
  for (let i = 0; i < shots; i++) {
    if (def.troops <= 0) break;
    const { damage, isCrit } = calculatePhysicalDamage(state, atk, def, atk.moved ? 2 : 0);
    const shotDmg = atkDef.isDoubleShot ? Math.round(damage * 0.65) : damage;
    const dealt = applyTroopDamage(def, shotDmg, state.logs);
    totalDmg += dealt;
    if (isCrit) {
      state.logs.push(`【暴擊】${atk.generalName} 攻擊 ${def.generalName} 造成 ${dealt} 傷！`);
    }
  }
  if (shots === 1) {
    state.logs.push(`${atk.generalName}（${atkDef.name}）攻擊 ${def.generalName}，造成 ${totalDmg} 傷害。`);
  } else {
    state.logs.push(`${atk.generalName} 連弩雙射 ${def.generalName}，共造成 ${totalDmg} 傷害！`);
  }

  // 草船借箭 counter-gain
  if (def.status.caochuanActive && (atkDef.category === 'archer' || dist > 1)) {
    const mult = def.generalId === 'zhugeliang' || def.generalId === 'lusu' ? 2 : 1;
    const gain = Math.round(totalDmg * 0.5 * mult);
    def.troops = Math.min(def.maxTroops, def.troops + gain);
    state.logs.push(`【草船借箭】${def.generalName} 回收箭矢轉化 +${gain} 兵力！`);
  }

  // 虎豹騎 knockback + morale -10
  if (atk.unitId === 't3_hubao' && def.troops > 0) {
    changeMorale(def, -10, state.units);
    const dx = Math.sign(def.x - atk.x);
    const dy = Math.sign(def.y - atk.y);
    const nx = def.x + dx;
    const ny = def.y + dy;
    if (
      nx >= 0 &&
      ny >= 0 &&
      nx < state.gridSize &&
      ny < state.gridSize &&
      state.terrain[ny][nx] !== 'wall' &&
      !state.units.some((u) => u.troops > 0 && u.x === nx && u.y === ny)
    ) {
      def.x = nx;
      def.y = ny;
      state.logs.push(`【虎豹騎】衝鋒擊退 ${def.generalName} 並降士氣 10！`);
    }
  }

  // 西涼鐵騎 aura morale -12
  if (atk.unitId === 't3_xiliang') {
    for (const e of state.units) {
      if (e.side !== atk.side && e.troops > 0 && manhattan(e.x, e.y, def.x, def.y) <= 1) {
        changeMorale(e, -12, state.units);
      }
    }
  }

  // 霹靂車 cross splash / 南蠻象兵 trample / 方天畫戟 cleave
  if (atkDef.isSplashCross || atkDef.isTrample || atk.equipment.weapon === 'fangtian') {
    const splashDmg = Math.round(totalDmg * 0.45);
    for (const other of state.units) {
      if (
        other.id !== def.id &&
        other.side !== atk.side &&
        other.troops > 0 &&
        manhattan(other.x, other.y, def.x, def.y) === 1
      ) {
        applyTroopDamage(other, splashDmg, state.logs);
        state.logs.push(`【濺射】波及 ${other.generalName} 造成 ${splashDmg} 傷害！`);
      }
    }
  }

  // 苦肉計 consumed
  atk.status.kuroActive = false;

  // Counter-attack if defender survived, in range, not confused, not noCounter
  if (def.troops > 0 && def.status.confusedTurns === 0 && def.status.noCounterTurns === 0) {
    const defRange = getUnitAttackRange(def, state.terrain[def.y][def.x]);
    const counterDist = manhattan(atk.x, atk.y, def.x, def.y);
    if (counterDist >= defRange.min && counterDist <= defRange.max) {
      const { damage: cDmg } = calculatePhysicalDamage(state, def, atk, 0);
      const reduced = Math.round(cDmg * 0.65);
      applyTroopDamage(atk, reduced, state.logs);
      state.logs.push(`↳ ${def.generalName} 反擊造成 ${reduced} 傷害。`);
    }
  }

  // 白馬義從: can move 1 tile after attack (reset moved if not yet hit-and-run)
  atk.acted = true;
  if (atkDef.isCavArcher) {
    atk.moved = false;
  }

  if (def.troops <= 0) {
    state.logs.push(`【擊破】${def.generalName} 部隊全滅！`);
    changeMorale(atk, 10, state.units);
    for (const ally of state.units) {
      if (ally.side === def.side && ally.troops > 0) {
        changeMorale(ally, -10, state.units);
      }
    }
  }

  return checkBattleFinished(state);
}

export function castBattleStratagem(
  prev: BattleState,
  casterId: string,
  stratagemId: string,
  targetId?: string
): BattleState {
  const state: BattleState = structuredClone(prev);
  const caster = state.units.find((u) => u.id === casterId);
  const sDef = STRATAGEM_MAP[stratagemId];
  if (!caster || !sDef || caster.acted || caster.troops <= 0 || caster.side !== state.activeSide) {
    return prev;
  }
  if ((caster.cooldowns[stratagemId] || 0) > 0) return prev;

  // Low stamina (<40%) blocks mid+ tier stratagems (zhi >= 70)
  if (caster.stamina / caster.maxStamina < 0.4 && sDef.zhiThreshold >= 70) {
    state.logs.push(`【疲勞】${caster.generalName} 體力低於 40%，無法施放中階以上計謀！`);
    return state;
  }

  // Stamina cost calculation
  let cost: number = sDef.staminaCost;
  if (caster.equipment.weapon === 'baiyushan') cost = Math.round(cost * 0.8);
  if (hasActiveBond(caster, state.units, 'wolong_fengchu')) cost = Math.round(cost * 0.8);
  if (stratagemId === 'ambush' && (caster.generalId === 'xiahouyuan' || caster.generalId === 'jiangwei')) {
    cost = 0;
  }
  if (stratagemId === 'east_wind' && caster.generalId === 'zhugeliang') cost = 0;

  if (caster.stamina < cost) {
    state.logs.push(`${caster.generalName} 體力不足，無法施放 ${sDef.name}。`);
    return state;
  }

  const cStats = getEffectiveStats(caster, state.units);
  const hasDunjia = caster.equipment.book === 'dunjia';

  // Self / global stratagems
  if (stratagemId === 'ambush') {
    const t = state.terrain[caster.y][caster.x];
    if (t !== 'forest' && t !== 'mountain') {
      state.logs.push(`【伏兵】需位於樹林或山地才可發動。`);
      return state;
    }
    caster.stamina -= cost;
    caster.status.hidden = true;
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【伏兵】${caster.generalName} 隱入${t === 'forest' ? '樹林' : '山地'}待機伏擊！`);
    return state;
  }

  if (stratagemId === 'east_wind') {
    caster.stamina -= cost;
    state.weather = 'wind';
    state.eastWindTurns = caster.generalId === 'zhugeliang' ? 3 : 2;
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【借東風】${caster.generalName} 呼風喚雨！全場火攻×2 持續 ${state.eastWindTurns} 回合！`);
    return state;
  }

  if (stratagemId === 'borrow_arrows') {
    caster.stamina -= cost;
    caster.status.caochuanActive = true;
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【草船借箭】${caster.generalName} 張開草船陣，弓箭減傷 80% 並轉化兵力！`);
    return state;
  }

  if (stratagemId === 'bitter_flesh') {
    caster.stamina -= cost;
    const lossRatio = caster.generalId === 'huanggai' ? 0.08 : 0.15;
    const loss = Math.round(caster.troops * lossRatio);
    caster.troops = Math.max(1, caster.troops - loss);
    caster.status.kuroActive = true;
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【苦肉計】${caster.generalName} 自損 ${loss} 兵，下次火攻／攻擊必中且無視識破！`);
    return state;
  }

  if (stratagemId === 'goad_morale') {
    caster.stamina -= cost;
    const isSig = ['liubei', 'sunce', 'sunjian'].includes(caster.generalId);
    const bonus = isSig ? 25 : 18;
    for (const u of state.units) {
      if (u.side === caster.side && u.troops > 0) {
        changeMorale(u, bonus, state.units);
        if (isSig) u.stamina = Math.min(u.maxStamina, u.stamina + 10);
      }
    }
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【激將法】${caster.generalName} 振奮全軍！我方全體士氣 +${bonus}${isSig ? '、體力 +10' : ''}！`);
    return state;
  }

  if (stratagemId === 'escape_gold') {
    caster.stamina -= cost;
    caster.status.confusedTurns = 0;
    caster.status.slowedTurns = 0;
    caster.status.chainedTurns = 0;
    const dir = caster.side === 'attacker' ? -1 : 1;
    for (let step = 0; step < 2; step++) {
      const nx = caster.x + dir;
      if (
        nx >= 0 &&
        nx < state.gridSize &&
        state.terrain[caster.y][nx] !== 'wall' &&
        !state.units.some((u) => u.troops > 0 && u.x === nx && u.y === caster.y)
      ) {
        caster.x = nx;
      }
    }
    if (caster.generalId === 'zhaoyun' || caster.generalId === 'caocao') {
      changeMorale(caster, 15, state.units);
    }
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【金蟬脫殼】${caster.generalName} 解除控制並靈活撤離 2 格！`);
    return state;
  }

  if (stratagemId === 'back_to_water') {
    caster.stamina -= cost;
    const isSig = ['lvbu', 'dianwei', 'zhoutai'].includes(caster.generalId);
    caster.morale = 100;
    caster.status.kuroActive = true;
    if (isSig) {
      const heal = Math.round(caster.maxTroops * 0.15);
      caster.troops = Math.min(caster.maxTroops, caster.troops + heal);
    } else {
      caster.status.defDebuffTurns = 2;
      caster.status.defDebuffRatio = 0.2;
    }
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【背水一戰】${caster.generalName} 破釜沉舟！士氣直衝 100，下次攻擊勢不可擋！`);
    return state;
  }

  if (stratagemId === 'wait_at_ease') {
    caster.stamina -= cost;
    const isSig = ['simayi', 'luxun', 'manchong'].includes(caster.generalId);
    const rec = isSig ? 30 : 20;
    for (const u of state.units) {
      if (u.troops <= 0) continue;
      if (u.side === caster.side) {
        u.stamina = Math.min(u.maxStamina, u.stamina + rec);
        changeMorale(u, 10, state.units);
      } else {
        u.stamina = Math.max(0, u.stamina - 12);
      }
    }
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【以逸待勞】我軍恢復體力 +${rec}、士氣 +10，敵軍體力 -12！`);
    return state;
  }

  if (stratagemId === 'reverse_host') {
    const target = state.units.find((u) => u.id === targetId && u.side === caster.side && u.id !== caster.id && u.troops > 0);
    if (!target || target.troops >= target.maxTroops * 0.3) {
      state.logs.push(`【反客為主】需指定兵力低於 30% 的友軍殘部。`);
      return state;
    }
    caster.stamina -= cost;
    caster.troops = Math.min(caster.maxTroops, caster.troops + target.troops);
    target.troops = 0;
    if (caster.generalId !== 'liubei' && caster.generalId !== 'caocao') {
      changeMorale(caster, -10, state.units);
    }
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(`【反客為主】${caster.generalName} 收編 ${target.generalName} 殘部併入我軍！`);
    return checkBattleFinished(state);
  }

  // Targeted enemy stratagems
  const target = state.units.find((u) => u.id === targetId && u.side !== caster.side && u.troops > 0);
  if (!target) return prev;
  if (manhattan(caster.x, caster.y, target.x, target.y) > sDef.range) return prev;

  // Weather restriction: rain blocks fire unless 遁甲天書
  if (stratagemId === 'fire' && state.weather === 'rain' && !hasDunjia) {
    state.logs.push(`【雨天】大雨滂沱，無法發動火攻！`);
    return state;
  }

  caster.stamina -= cost;
  caster.acted = true;
  caster.cooldowns[stratagemId] = sDef.cooldown;

  const { successRate, seeThroughRate } = calculateStratagemChance(caster, target, state.units, stratagemId);
  const rollSee = Math.random();
  const isControl = ['taunt', 'confuse', 'false_report', 'slow', 'chain'].includes(stratagemId);

  if (rollSee < seeThroughRate) {
    state.logs.push(`【識破】${target.generalName} 識破了 ${caster.generalName} 的 ${sDef.name}！`);
    // Sima Yi reflects control stratagems
    if (target.generalId === 'simayi' && isControl) {
      caster.status.confusedTurns = 1;
      state.logs.push(`【司馬懿反制】控制計謀反彈，${caster.generalName} 反遭混亂！`);
    }
    caster.status.kuroActive = false;
    return state;
  }

  if (Math.random() > successRate) {
    state.logs.push(`【計謀失敗】${caster.generalName} 對 ${target.generalName} 施放 ${sDef.name} 未命中。`);
    caster.status.kuroActive = false;
    return state;
  }

  const duduBoost = hasActiveBond(caster, state.units, 'wu_dudu') ? 1.2 : 1.0;

  if (stratagemId === 'taunt') {
    const targets =
      caster.generalId === 'zhangfei'
        ? state.units.filter((u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 1)
        : [target];
    for (const t of targets) {
      if (t.unitId === 't3_baier' && !t.status.immuneControlUsed) {
        t.status.immuneControlUsed = true;
        state.logs.push(`【白毦兵】${t.generalName} 免疫挑釁！`);
      } else {
        t.status.tauntedById = caster.id;
      }
    }
    state.logs.push(`【挑釁】${caster.generalName} 激怒了 ${targets.map((t) => t.generalName).join('、')}！`);
  } else if (stratagemId === 'slow') {
    target.status.slowedTurns = 2;
    if (caster.generalId === 'haozhao') changeMorale(target, -15, state.units);
    state.logs.push(`【緩兵之計】${target.generalName} 移速減半 2 回合！`);
  } else if (stratagemId === 'fire') {
    const isMaster = caster.generalId === 'zhouyu' || caster.generalId === 'luxun';
    const windSpread = state.weather === 'wind' || state.eastWindTurns > 0;
    const hitList = new Set<BattleUnit>([target]);
    if (isMaster || windSpread) {
      for (const u of state.units) {
        if (u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= (state.eastWindTurns > 0 ? 2 : 1)) {
          hitList.add(u);
        }
      }
    }
    // 連環計 chain spread
    if (target.status.chainedTurns > 0) {
      for (const u of state.units) {
        if (u.side !== caster.side && u.troops > 0 && u.status.chainedTurns > 0) {
          hitList.add(u);
        }
      }
    }
    for (const t of hitList) {
      const tDef = UNIT_MAP[t.unitId];
      const terrain = state.terrain[t.y][t.x];
      let mult = 1.2 * duduBoost;
      if (terrain === 'forest') mult *= 1.3;
      if (tDef.isFireWeak) mult *= 2.0;
      if (state.eastWindTurns > 0) mult *= 2.0;
      const dmg = Math.round((220 + cStats.zhi * 4.5) * mult);
      applyTroopDamage(t, dmg, state.logs);
      t.status.burnTurns = Math.max(t.status.burnTurns, isMaster ? 3 : 2);
      state.logs.push(`【火攻】${t.generalName} 遭烈火焚燒，損失 ${dmg} 兵並持續灼燒！`);
    }
  } else if (stratagemId === 'rockfall') {
    const dmg = Math.round((240 + cStats.zhi * 4.2) * 1.3);
    applyTroopDamage(target, dmg, state.logs);
    if (Math.random() < 0.4) target.status.confusedTurns = 1;
    state.logs.push(`【落石】巨石轟擊 ${target.generalName} 造成 ${dmg} 傷害！`);
  } else if (stratagemId === 'confuse') {
    if (target.unitId === 't3_baier' && !target.status.immuneControlUsed) {
      target.status.immuneControlUsed = true;
      state.logs.push(`【白毦兵】${target.generalName} 免疫混亂！`);
    } else {
      target.status.confusedTurns = 1;
      target.status.defDebuffTurns = 1;
      target.status.defDebuffRatio = caster.generalId === 'guojia' ? 0.35 : 0.25;
      state.logs.push(`【混亂】${target.generalName} 陷入混亂無法行動！`);
    }
  } else if (stratagemId === 'false_report') {
    const targets =
      caster.generalId === 'xunyu'
        ? state.units.filter((u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 1).slice(0, 2)
        : [target];
    for (const t of targets) {
      const dx = Math.sign(t.x - caster.x) || (t.side === 'defender' ? 1 : -1);
      for (let step = 0; step < 2; step++) {
        const nx = t.x + dx;
        if (
          nx >= 0 &&
          nx < state.gridSize &&
          state.terrain[t.y][nx] !== 'wall' &&
          !state.units.some((u) => u.troops > 0 && u.x === nx && u.y === t.y)
        ) {
          t.x = nx;
        }
      }
      t.acted = true;
    }
    state.logs.push(`【偽報】${targets.map((t) => t.generalName).join('、')} 誤信假軍報被迫後撤！`);
  } else if (stratagemId === 'water_attack') {
    let mult = 1.45 * duduBoost;
    if (state.weather === 'rain') mult *= 1.3;
    const guanyuBonus = caster.generalId === 'guanyu' ? cStats.wu * 2.5 : 0;
    const dmg = Math.round((260 + cStats.zhi * 4.5 + guanyuBonus) * mult);
    applyTroopDamage(target, dmg, state.logs);
    target.status.slowedTurns = 2;
    const dx = Math.sign(target.x - caster.x);
    const nx = target.x + dx;
    if (
      nx >= 0 &&
      nx < state.gridSize &&
      state.terrain[target.y][nx] !== 'wall' &&
      !state.units.some((u) => u.troops > 0 && u.x === nx && u.y === target.y)
    ) {
      target.x = nx;
    }
    state.logs.push(`【水攻】大水淹沒 ${target.generalName}，造成 ${dmg} 傷並擊退減速！`);
  } else if (stratagemId === 'chain') {
    const cap = caster.generalId === 'pangtong' ? 5 : 4;
    const targets = state.units
      .filter((u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 2)
      .slice(0, cap);
    for (const t of targets) {
      t.status.chainedTurns = 2;
      if (caster.generalId === 'pangtong') {
        t.status.defDebuffTurns = 2;
        t.status.defDebuffRatio = 0.2;
      }
    }
    state.logs.push(`【連環計】鎖住 ${targets.map((t) => t.generalName).join('、')} 2 回合，火攻將 100% 連鎖！`);
  } else if (stratagemId === 'sow_discord') {
    const neighbor = state.units.find(
      (u) => u.side === target.side && u.id !== target.id && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 2
    );
    if (neighbor) {
      const { damage } = calculatePhysicalDamage(state, target, neighbor, 0);
      applyTroopDamage(neighbor, Math.round(damage * 0.8), state.logs);
      if (caster.generalId === 'jiaxu') {
        changeMorale(target, -20, state.units);
        changeMorale(neighbor, -20, state.units);
      }
      state.logs.push(`【離間】${target.generalName} 誤攻友軍 ${neighbor.generalName}！`);
    } else {
      changeMorale(target, -20, state.units);
      state.logs.push(`【反間】${target.generalName} 軍心動搖，士氣 -20！`);
    }
  } else if (stratagemId === 'beauty_trap') {
    target.status.defDebuffTurns = 2;
    target.status.defDebuffRatio = 0.3;
    changeMorale(target, -15, state.units);
    state.logs.push(`【美人計】${target.generalName} 防禦 -30% 持續 2 回合！`);
  } else if (stratagemId === 'ten_ambush') {
    const surrounders = state.units.filter(
      (u) => u.side === caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 2
    ).length;
    const req = caster.generalId === 'chengyu' ? 2 : 3;
    if (surrounders < req) {
      state.logs.push(`【十面埋伏】需要至少 ${req} 支部隊包圍目標（目前 ${surrounders}）。`);
      return state;
    }
    changeMorale(target, -40, state.units);
    target.status.noRetreatTurns = 2;
    state.logs.push(`【十面埋伏】${target.generalName} 陷入重圍，士氣 -40 且 2 回合無法撤退！`);
  } else if (stratagemId === 'empty_fort') {
    if (caster.troops >= target.troops * 0.35) {
      state.logs.push(`【空城計】僅能於我方兵力遠低於敵軍時發動。`);
      return state;
    }
    const dx = Math.sign(target.x - caster.x) || 1;
    for (let step = 0; step < 2; step++) {
      const nx = target.x + dx;
      if (nx >= 0 && nx < state.gridSize && !state.units.some((u) => u.troops > 0 && u.x === nx && u.y === target.y)) {
        target.x = nx;
      }
    }
    target.acted = true;
    state.logs.push(`【空城計】${caster.generalName} 鎮定退敵！${target.generalName} 疑懼後撤 2 格並停攻！`);
  } else if (stratagemId === 'arrow_rain') {
    const isSig = ['huangzhong', 'taishici', 'xiahouyuan'].includes(caster.generalId);
    const hitTargets = state.units.filter(
      (u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 1
    );
    for (const t of hitTargets) {
      const base = calculatePhysicalDamage(state, caster, t, 0).damage;
      const dmg = Math.round(base * (isSig ? 1.35 : 1.05));
      applyTroopDamage(t, dmg, state.logs);
    }
    state.logs.push(`【萬箭齊發】${caster.generalName} 箭雨覆蓋 ${hitTargets.map((t) => t.generalName).join('、')}！`);
  } else if (stratagemId === 'poison_mist') {
    const isSig = ['menghuo', 'zhurong', 'jiaxu'].includes(caster.generalId);
    const hitTargets = isSig
      ? state.units.filter((u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 1)
      : [target];
    for (const t of hitTargets) {
      const dmg = Math.round((200 + cStats.zhi * 4.0) * (isSig ? 1.2 : 1.0));
      applyTroopDamage(t, dmg, state.logs);
      t.status.burnTurns = Math.max(t.status.burnTurns, 3);
      t.status.defDebuffTurns = 2;
      t.status.defDebuffRatio = 0.2;
    }
    state.logs.push(`【毒煙攻】瘴氣籠罩 ${hitTargets.map((t) => t.generalName).join('、')}，持續中毒且防禦 -20%！`);
  } else if (stratagemId === 'night_raid') {
    const isSig = ['ganning', 'zhangliao', 'weiyan'].includes(caster.generalId);
    const base = calculatePhysicalDamage(state, caster, target, 2).damage;
    const dmg = Math.round(base * (isSig ? 1.65 : 1.35));
    applyTroopDamage(target, dmg, state.logs);
    changeMorale(target, -15, state.units);
    target.status.noCounterTurns = 1;
    state.logs.push(`【劫營奇襲】${caster.generalName} 突襲 ${target.generalName} 造成 ${dmg} 傷並降士氣 15！`);
  } else if (stratagemId === 'lure_tiger') {
    const dx = Math.sign(caster.x - target.x);
    const dy = Math.sign(caster.y - target.y);
    for (let step = 0; step < 2; step++) {
      const nx = target.x + dx;
      const ny = target.y + dy;
      if (
        nx >= 0 &&
        ny >= 0 &&
        nx < state.gridSize &&
        ny < state.gridSize &&
        state.terrain[ny][nx] !== 'wall' &&
        !state.units.some((u) => u.troops > 0 && u.x === nx && u.y === ny)
      ) {
        target.x = nx;
        target.y = ny;
      }
    }
    target.status.defDebuffTurns = 2;
    target.status.defDebuffRatio = 0.2;
    if (caster.generalId === 'fazheng' || caster.generalId === 'lukang') {
      changeMorale(target, -15, state.units);
    }
    state.logs.push(`【調虎離山】${target.generalName} 被誘離原本防禦地形，防禦 -20%！`);
  } else if (stratagemId === 'fire_camps') {
    if (state.weather === 'rain' && !hasDunjia) {
      state.logs.push(`【雨天】大雨滂沱，無法發動火燒連營！`);
      return state;
    }
    const isSig = caster.generalId === 'luxun' || caster.generalId === 'zhouyu';
    const hitTargets = state.units.filter(
      (u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 2
    );
    for (const t of hitTargets) {
      const tDef = UNIT_MAP[t.unitId];
      let mult = 1.35 * duduBoost;
      if (state.terrain[t.y][t.x] === 'forest') mult *= isSig ? 1.5 : 1.3;
      if (tDef.isFireWeak) mult *= 2.0;
      if (state.eastWindTurns > 0) mult *= 2.0;
      const dmg = Math.round((250 + cStats.zhi * 4.8) * mult);
      applyTroopDamage(t, dmg, state.logs);
      t.status.burnTurns = Math.max(t.status.burnTurns, 3);
      if (isSig) changeMorale(t, -20, state.units);
    }
    state.logs.push(`【火燒連營】烈焰吞噬 ${hitTargets.map((t) => t.generalName).join('、')} 連營！`);
  } else if (stratagemId === 'attack_heart') {
    const isSig = caster.generalId === 'zhugeliang' || caster.generalId === 'masu';
    changeMorale(target, -35, state.units);
    const ratio = isSig ? 0.2 : 0.12;
    const defected = Math.round(target.troops * ratio);
    applyTroopDamage(target, defected, state.logs);
    caster.troops = Math.min(caster.maxTroops, caster.troops + defected);
    state.logs.push(`【攻心計】瓦解 ${target.generalName} 士氣 -35，策反 ${defected} 兵歸降我軍！`);
  } else if (stratagemId === 'loot_in_fire') {
    const vulnerable = target.status.burnTurns > 0 || target.status.confusedTurns > 0 || target.morale < 50;
    const mult = vulnerable ? 1.7 : 1.25;
    const base = calculatePhysicalDamage(state, caster, target, 0).damage;
    const dmg = Math.round(base * mult);
    applyTroopDamage(target, dmg, state.logs);
    if (caster.generalId === 'caocao' || caster.generalId === 'ganning') {
      changeMorale(caster, 10, state.units);
    }
    state.logs.push(`【趁火打劫】${caster.generalName} 趁亂重創 ${target.generalName} 造成 ${dmg} 傷！`);
  } else if (stratagemId === 'eight_gates') {
    const isSig = caster.generalId === 'caoren' || caster.generalId === 'xushu';
    const hitTargets = state.units.filter(
      (u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 1
    );
    for (const t of hitTargets) {
      const dmg = Math.round((210 + cStats.zhi * 3.8) * 1.1);
      applyTroopDamage(t, dmg, state.logs);
      t.status.chainedTurns = Math.max(t.status.chainedTurns, isSig ? 2 : 1);
      t.status.defDebuffTurns = isSig ? 2 : 1;
      t.status.defDebuffRatio = 0.25;
    }
    state.logs.push(`【八門金鎖陣】封鎖 ${hitTargets.map((t) => t.generalName).join('、')} 並降防 25%！`);
  } else if (stratagemId === 'thunder_sky') {
    const isSig = caster.generalId === 'zhangjiao' || caster.generalId === 'zhugeliang';
    const rainMult = isSig && state.weather === 'rain' ? 1.4 : 1.0;
    const hitTargets = state.units.filter(
      (u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 1
    );
    for (const t of hitTargets) {
      const dmg = Math.round((270 + cStats.zhi * 5.0) * 1.5 * rainMult);
      applyTroopDamage(t, dmg, state.logs);
      changeMorale(t, -15, state.units);
      if (Math.random() < 0.5) t.status.confusedTurns = 1;
    }
    state.logs.push(`【呼風喚雷】天雷轟落，重創 ${hitTargets.map((t) => t.generalName).join('、')}！`);
  }

  caster.status.kuroActive = false;
  return checkBattleFinished(state);
}

export function switchUnitFormation(prev: BattleState, unitId: string, formation: FormationId): BattleState {
  const state: BattleState = structuredClone(prev);
  const u = state.units.find((x) => x.id === unitId);
  if (!u || u.side !== state.activeSide || u.troops <= 0) return prev;
  if (formation === 'bagua' && getEffectiveStats(u, state.units).zhi < 85) return prev;
  if (u.stamina < 5) return prev;
  u.formation = formation;
  u.stamina -= 5;
  state.logs.push(`${u.generalName} 變陣為【${formation}】（耗體 5）。`);
  return state;
}

// ===== 5-ROUND DUEL =====
export function startBattleDuel(prev: BattleState, attackerId: string, defenderId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const atk = state.units.find((u) => u.id === attackerId);
  const def = state.units.find((u) => u.id === defenderId);
  if (!atk || !def || atk.acted || manhattan(atk.x, atk.y, def.x, def.y) !== 1) return prev;

  // Check if auto-defender refuses duel
  if (def.side === 'defender' && state.isAutoDefender && !state.defenderAllowDuel) {
    for (const u of state.units) {
      if (u.side === def.side && u.troops > 0) changeMorale(u, -8, state.units);
    }
    atk.acted = true;
    state.logs.push(`【拒戰】${def.generalName} 依駐防預案一律拒戰，守軍全體士氣 -8！`);
    return state;
  }

  const atkWu = getEffectiveStats(atk, state.units).wu;
  const defWu = getEffectiveStats(def, state.units).wu;
  atk.stamina = Math.max(0, atk.stamina - 15);
  def.stamina = Math.max(0, def.stamina - 15);

  const duel: DuelState = {
    attackerUnitId: atk.id,
    defenderUnitId: def.id,
    attackerName: atk.generalName,
    defenderName: def.generalName,
    attackerWu: atkWu,
    defenderWu: defWu,
    attackerHp: 100 + atkWu * 2,
    attackerMaxHp: 100 + atkWu * 2,
    defenderHp: 100 + defWu * 2,
    defenderMaxHp: 100 + defWu * 2,
    attackerStamina: atk.stamina,
    defenderStamina: def.stamina,
    attackerTrickUsed: false,
    defenderTrickUsed: false,
    attackerHasQinglong: atk.equipment.weapon === 'qinglong',
    defenderHasQinglong: def.equipment.weapon === 'qinglong',
    round: 1,
    logs: [`【單挑開始】${atk.generalName}(武${atkWu}) VS ${def.generalName}(武${defWu})！`],
    finished: false,
    winner: null,
  };
  state.duel = duel;
  atk.acted = true;
  return state;
}

export function resolveDuelRound(prev: BattleState, playerMove: DuelMove): BattleState {
  const state: BattleState = structuredClone(prev);
  const d = state.duel;
  if (!d || d.finished) return prev;

  // AI picks move
  const aiMoves: DuelMove[] = ['heavy', 'defend'];
  if (d.defenderStamina >= 20) aiMoves.push('ultimate');
  if (!d.defenderTrickUsed && d.defenderHp < d.defenderMaxHp * 0.4) aiMoves.push('trick');
  const aiMove = aiMoves[Math.floor(Math.random() * aiMoves.length)];

  let aMove = playerMove;
  if (aMove === 'ultimate' && d.attackerStamina < 20) aMove = 'heavy';
  if (aMove === 'trick' && (d.attackerTrickUsed || d.attackerHp >= d.attackerMaxHp * 0.4)) aMove = 'heavy';

  const baseA = Math.round(28 + d.attackerWu * 0.55);
  const baseD = Math.round(28 + d.defenderWu * 0.55);

  let dmgToD = 0;
  let dmgToA = 0;

  if (aMove === 'ultimate') d.attackerStamina = Math.max(0, d.attackerStamina - 20);
  if (aiMove === 'ultimate') d.defenderStamina = Math.max(0, d.defenderStamina - 20);
  if (aMove === 'trick') d.attackerTrickUsed = true;
  if (aiMove === 'trick') d.defenderTrickUsed = true;

  // RPS resolution
  if (aMove === 'trick') {
    dmgToD = Math.round(baseA * 1.5);
  } else if (aMove === 'heavy') {
    if (aiMove === 'defend') {
      dmgToD = Math.round(baseA * 0.4);
      dmgToA += Math.round(baseD * 0.65); // counter
    } else {
      dmgToD = Math.round(baseA * 1.15);
    }
  } else if (aMove === 'ultimate') {
    if (aiMove === 'heavy') {
      dmgToD = 0; // interrupted!
    } else {
      dmgToD = Math.round(baseA * 1.6);
    }
  }

  if (aiMove === 'trick') {
    dmgToA += Math.round(baseD * 1.5);
  } else if (aiMove === 'heavy') {
    if (aMove === 'defend') {
      dmgToA += Math.round(baseD * 0.4);
      dmgToD += Math.round(baseA * 0.65);
    } else {
      dmgToA += Math.round(baseD * 1.15);
    }
  } else if (aiMove === 'ultimate') {
    if (aMove === 'heavy') {
      dmgToA += 0;
    } else {
      dmgToA += Math.round(baseD * 1.6);
    }
  }

  // 青龍偃月刀 first hit crit
  if (d.round === 1 && d.attackerHasQinglong && dmgToD > 0) dmgToD = Math.round(dmgToD * 1.4);
  if (d.round === 1 && d.defenderHasQinglong && dmgToA > 0) dmgToA = Math.round(dmgToA * 1.4);

  d.defenderHp = Math.max(0, d.defenderHp - dmgToD);
  d.attackerHp = Math.max(0, d.attackerHp - dmgToA);

  const label: Record<DuelMove, string> = {
    heavy: '猛攻',
    defend: '防禦',
    ultimate: '必殺',
    trick: '暗器/拖刀計',
  };
  d.logs.push(
    `第 ${d.round} 回合：${d.attackerName}[${label[aMove]}] vs ${d.defenderName}[${label[aiMove]}] → 敵受 ${dmgToD} 傷、我受 ${dmgToA} 傷`
  );

  if (d.defenderHp <= 0 || d.attackerHp <= 0 || d.round >= 5) {
    d.finished = true;
    if (d.defenderHp <= 0 && d.attackerHp > 0) d.winner = 'attacker';
    else if (d.attackerHp <= 0 && d.defenderHp > 0) d.winner = 'defender';
    else if (d.attackerHp > d.defenderHp) d.winner = 'attacker';
    else if (d.defenderHp > d.attackerHp) d.winner = 'defender';
    else d.winner = 'draw';

    const atkUnit = state.units.find((u) => u.id === d.attackerUnitId);
    const defUnit = state.units.find((u) => u.id === d.defenderUnitId);
    if (d.winner === 'attacker' && atkUnit && defUnit) {
      d.logs.push(`【單挑勝】${d.attackerName} 斬落馬下！我軍士氣+20，敵軍士氣-30！`);
      for (const u of state.units) {
        if (u.side === atkUnit.side) changeMorale(u, 20, state.units);
        else changeMorale(u, -30, state.units);
      }
      defUnit.stamina = 0;
      applyTroopDamage(defUnit, Math.round(defUnit.troops * 0.25), state.logs);
    } else if (d.winner === 'defender' && atkUnit && defUnit) {
      d.logs.push(`【單挑敗】${d.defenderName} 勝出！我軍士氣-30，敵軍士氣+20！`);
      for (const u of state.units) {
        if (u.side === defUnit.side) changeMorale(u, 20, state.units);
        else changeMorale(u, -30, state.units);
      }
      atkUnit.stamina = 0;
      applyTroopDamage(atkUnit, Math.round(atkUnit.troops * 0.25), state.logs);
    } else {
      d.logs.push(`【平手】大戰五回合不分勝負。`);
    }
    state.logs.push(d.logs[d.logs.length - 1]);
  } else {
    d.round += 1;
  }

  return checkBattleFinished(state);
}

export function closeDuelModal(prev: BattleState): BattleState {
  return { ...prev, duel: null };
}

export function endBattleSideTurn(prev: BattleState): BattleState {
  let state: BattleState = structuredClone(prev);
  if (state.finished) return state;

  const nextSide: 'attacker' | 'defender' =
    state.activeSide === 'attacker' ? 'defender' : 'attacker';

  if (nextSide === 'attacker') {
    state.turn += 1;
    if (state.eastWindTurns > 0) {
      state.eastWindTurns -= 1;
      if (state.eastWindTurns === 0) state.weather = 'sunny';
    }
  }
  state.activeSide = nextSide;

  // Tick start-of-turn effects for active side
  for (const u of state.units) {
    if (u.side !== nextSide || u.troops <= 0) continue;
    u.moved = false;
    u.acted = false;
    // Stamina -4 per battlefield turn
    u.stamina = Math.max(0, u.stamina - 4);
    // Cooldowns
    for (const k of Object.keys(u.cooldowns)) {
      if (u.cooldowns[k] > 0) u.cooldowns[k] -= 1;
    }
    // Burn DoT (8% troops)
    if (u.status.burnTurns > 0) {
      const burn = Math.max(30, Math.round(u.troops * 0.08));
      applyTroopDamage(u, burn, state.logs);
      u.status.burnTurns -= 1;
      state.logs.push(`【灼燒】${u.generalName} 損失 ${burn} 兵。`);
    }
    if (u.status.confusedTurns > 0) {
      u.status.confusedTurns -= 1;
      u.moved = true;
      u.acted = true;
    }
    if (u.status.slowedTurns > 0) u.status.slowedTurns -= 1;
    if (u.status.chainedTurns > 0) u.status.chainedTurns -= 1;
    if (u.status.defDebuffTurns > 0) u.status.defDebuffTurns -= 1;
    if (u.status.noRetreatTurns > 0) u.status.noRetreatTurns -= 1;
    if (u.status.noCounterTurns > 0) u.status.noCounterTurns -= 1;
    u.status.caochuanActive = false;

    // Morale 0 => Rout! Retreat 3 tiles & -15% troops
    if (u.morale <= 0 && u.troops > 0) {
      const loss = Math.round(u.troops * 0.15);
      applyTroopDamage(u, loss, state.logs);
      const dir = u.side === 'attacker' ? -1 : 1;
      u.x = Math.max(0, Math.min(state.gridSize - 1, u.x + dir * 2));
      u.morale = 20;
      u.moved = true;
      u.acted = true;
      state.logs.push(`【潰逃】${u.generalName} 士氣歸零潰逃，額外損失 ${loss} 兵！`);
    }
  }

  state = checkBattleFinished(state);
  if (state.finished) return state;

  // Run AI automatically if active side is AI-controlled
  if (
    (state.activeSide === 'defender' && state.isAutoDefender) ||
    (state.activeSide === 'attacker' && state.isAutoAttacker)
  ) {
    state = runAiBattleTurn(state);
  }
  return state;
}

export function runAiBattleTurn(prev: BattleState): BattleState {
  let state: BattleState = structuredClone(prev);
  const side = state.activeSide;
  const policy = side === 'defender' ? state.defenderAiPolicy : 'aggressive';

  // Policy: retreat_30 -> if defender total troops < 30% max, retreat to preserve troops
  if (side === 'defender' && policy === 'retreat_30') {
    const cur = state.units.filter((u) => u.side === 'defender').reduce((s, u) => s + u.troops, 0);
    const max = state.units.filter((u) => u.side === 'defender').reduce((s, u) => s + u.maxTroops, 0);
    if (max > 0 && cur < max * 0.3) {
      state.logs.push(`【保全實力】守軍兵力低於 30%，依預案主動撤退保兵！`);
      for (const u of state.units) {
        if (u.side === 'defender') u.troops = 0;
      }
      return checkBattleFinished(state);
    }
  }

  const aiUnits = state.units.filter((u) => u.side === side && u.troops > 0 && !u.acted);
  for (const unitRef of aiUnits) {
    if (state.finished) break;
    const unit = state.units.find((u) => u.id === unitRef.id);
    if (!unit || unit.troops <= 0 || unit.acted) continue;

    const enemies = state.units.filter((u) => u.side !== side && u.troops > 0 && !u.status.hidden);
    if (enemies.length === 0) break;

    // 1. Check custom stratagem triggers (for defender)
    let castDone = false;
    if (side === 'defender' && state.defenderTriggers.length > 0) {
      for (const trig of state.defenderTriggers) {
        if (!unit.equippedStratagems.includes(trig.stratagemId)) continue;
        const sDef = STRATAGEM_MAP[trig.stratagemId];
        if (!sDef || (unit.cooldowns[trig.stratagemId] || 0) > 0) continue;

        let matchedTarget: BattleUnit | undefined;
        if (trig.condition === 'enemy_in_forest') {
          matchedTarget = enemies.find(
            (e) =>
              state.terrain[e.y][e.x] === 'forest' &&
              manhattan(unit.x, unit.y, e.x, e.y) <= sDef.range
          );
        } else if (trig.condition === 'enemy_troops_2x') {
          matchedTarget = enemies.find(
            (e) => e.troops >= unit.troops * 2 && manhattan(unit.x, unit.y, e.x, e.y) <= sDef.range
          );
        } else if (trig.condition === 'enemy_high_wu_near') {
          matchedTarget = enemies.find(
            (e) => e.stats.wu >= 85 && manhattan(unit.x, unit.y, e.x, e.y) <= sDef.range
          );
        } else if (trig.condition === 'enemy_in_water') {
          matchedTarget = enemies.find(
            (e) =>
              state.terrain[e.y][e.x] === 'water' &&
              manhattan(unit.x, unit.y, e.x, e.y) <= sDef.range
          );
        }
        if (matchedTarget) {
          state = castBattleStratagem(state, unit.id, trig.stratagemId, matchedTarget.id);
          castDone = true;
          break;
        }
      }
    }
    if (castDone) continue;

    // 2. Move according to policy
    enemies.sort((a, b) => manhattan(unit.x, unit.y, a.x, a.y) - manhattan(unit.x, unit.y, b.x, b.y));
    const nearest = enemies[0];
    const range = getUnitAttackRange(unit, state.terrain[unit.y][unit.x]);

    if (!unit.moved) {
      const reachable = Array.from(getReachableTiles(state, unit)).map((k) => {
        const [x, y] = k.split(',').map(Number);
        return { x, y };
      });
      if (reachable.length > 0) {
        if (policy === 'hold') {
          // Stay on wall/forest/mountain if already there; otherwise move to nearest defensive tile in range
          const curT = state.terrain[unit.y][unit.x];
          if (curT !== 'wall' && curT !== 'mountain' && curT !== 'forest') {
            const defTile = reachable.find((t) => ['wall', 'mountain', 'forest'].includes(state.terrain[t.y][t.x]));
            if (defTile) state = moveBattleUnit(state, unit.id, defTile.x, defTile.y);
          }
        } else if (policy === 'lure' && state.turn <= 2) {
          // Pull back slightly first 2 turns
          reachable.sort(
            (a, b) => manhattan(b.x, b.y, nearest.x, nearest.y) - manhattan(a.x, a.y, nearest.x, nearest.y)
          );
          state = moveBattleUnit(state, unit.id, reachable[0].x, reachable[0].y);
        } else {
          // Aggressive: move closest to attack range
          reachable.sort((a, b) => {
            const da = Math.abs(manhattan(a.x, a.y, nearest.x, nearest.y) - range.max);
            const db = Math.abs(manhattan(b.x, b.y, nearest.x, nearest.y) - range.max);
            return da - db;
          });
          if (manhattan(unit.x, unit.y, nearest.x, nearest.y) > range.max) {
            state = moveBattleUnit(state, unit.id, reachable[0].x, reachable[0].y);
          }
        }
      }
    }

    // 3. Attack or cast stratagem if in range
    const refreshed = state.units.find((u) => u.id === unit.id);
    if (!refreshed || refreshed.troops <= 0 || refreshed.acted) continue;
    const targetInRange = state.units.find(
      (e) =>
        e.side !== side &&
        e.troops > 0 &&
        !e.status.hidden &&
        manhattan(refreshed.x, refreshed.y, e.x, e.y) >= range.min &&
        manhattan(refreshed.x, refreshed.y, e.x, e.y) <= range.max
    );

    if (targetInRange) {
      // Chance to cast fire/confuse if high int
      const fireOrConfuse = refreshed.equippedStratagems.find(
        (sid) =>
          (sid === 'fire' || sid === 'confuse' || sid === 'water_attack') &&
          (refreshed.cooldowns[sid] || 0) === 0 &&
          refreshed.stamina >= (STRATAGEM_MAP[sid]?.staminaCost || 20) &&
          manhattan(refreshed.x, refreshed.y, targetInRange.x, targetInRange.y) <= (STRATAGEM_MAP[sid]?.range || 2)
      );
      if (fireOrConfuse && refreshed.stats.zhi >= 80 && Math.random() < 0.45) {
        state = castBattleStratagem(state, refreshed.id, fireOrConfuse, targetInRange.id);
      } else {
        state = attackBattleUnit(state, refreshed.id, targetInRange.id);
      }
    } else if (side === 'attacker' && state.isSiege && state.gateHp > 0) {
      state = attackGateOrWall(state, refreshed.id);
    }
  }

  if (!state.finished) {
    // Hand turn back to other side (avoid infinite recursion if both sides are auto!)
    if (!(state.isAutoAttacker && state.isAutoDefender)) {
      return endBattleSideTurn(state);
    }
  }
  return state;
}

export function resolveFullAutoBattle(initial: BattleState): BattleState {
  let state: BattleState = {
    ...structuredClone(initial),
    isAutoAttacker: true,
    isAutoDefender: true,
  };
  let guard = 0;
  while (!state.finished && guard < 40) {
    state = runAiBattleTurn(state);
    if (state.finished) break;
    // Flip turn manually without recursing
    const nextSide: 'attacker' | 'defender' =
      state.activeSide === 'attacker' ? 'defender' : 'attacker';
    if (nextSide === 'attacker') state.turn += 1;
    state.activeSide = nextSide;
    for (const u of state.units) {
      if (u.side === nextSide && u.troops > 0) {
        u.moved = false;
        u.acted = false;
        u.stamina = Math.max(0, u.stamina - 4);
      }
    }
    guard += 1;
  }
  if (!state.finished) {
    const atkTotal = state.units.filter((u) => u.side === 'attacker').reduce((s, u) => s + u.troops, 0);
    const defTotal = state.units.filter((u) => u.side === 'defender').reduce((s, u) => s + u.troops, 0);
    state.finished = true;
    state.winner = atkTotal >= defTotal ? 'attacker' : 'defender';
    state.summary = {
      attackerLosses: Math.round(atkTotal * 0.25),
      defenderLosses: Math.round(defTotal * 0.25),
      capturedGeneralIds: [],
      goldLooted: state.winner === 'attacker' ? 200 : 100,
    };
  }
  return state;
}
