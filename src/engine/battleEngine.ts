import { counterFormationsAgainst, formationMatchup } from '../data/formations';
import { STRATAGEM_MAP } from '../data/stratagems';
import { FORMATIONS, TERRAIN_INFO, UNIT_MAP } from '../data/units';
import { pickWeakestEnemy } from '../utils/ai';
import { encirclementAfterReinforcement } from '../utils/round7';
import { battleConditionMods } from '../utils/round19';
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
  combinedDefensePointsFor,
  calculateStratagemChance,
  getEffectiveStats,
  getFormationAttackMult,
  getFormationDefenseMult,
  getMoraleDefenseFactor,
  getReachableTiles,
  getUnitAttackRange,
  hasActiveBond,
  manhattan,
} from './combat';
import { generateBattleTerrain } from '../utils/battleTerrain';
import { TACTICS, FORT_MAP } from '../data/round14';
import { BATTLE_ITEM_MAP } from '../data/round16';
import { lootForDefeatedGenerals } from '../utils/round16';
import type { FortificationKind } from '../types/game';

export { generateBattleTerrain };

// 第五輪：每格高度 0 低地／1 平地／2 高地，與 terrain 對齊。
// 山地格一定是高地（2），城牆 1，水域 0；其餘格用座標雜湊決定 0 或 1，
// 同一座城同一主題的戰場，每次開戰高度都一樣（不會每回合亂變）。
export function generateBattleElevation(
  gridSize: 8 | 10,
  terrain: TerrainType[][]
): number[][] {
  const elev: number[][] = [];
  for (let y = 0; y < gridSize; y++) {
    const row: number[] = [];
    for (let x = 0; x < gridSize; x++) {
      const t = terrain[y][x];
      if (t === 'mountain') row.push(2);
      else if (t === 'wall') row.push(1);
      else if (t === 'water') row.push(0);
      else row.push((x * 7 + y * 13) % 5 === 0 ? 2 : (x * 3 + y * 5) % 4 === 0 ? 0 : 1);
    }
    elev.push(row);
  }
  return elev;
}

export interface BattleArmyMember {
  general: General;
  unitId: string;
  troops: number;
  formation?: FormationId;
  x?: number;
  y?: number;
  deputy?: General; // 第十四輪副將
  altUnitId?: string; // 第十四輪副兵裝
}

export function makeBattleUnit(
  side: 'attacker' | 'defender',
  faction: FactionId,
  m: BattleArmyMember,
  x: number,
  y: number,
  idx: number,
  moraleBonus = 0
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
    morale: Math.min(100, 85 + moraleBonus),
    unitId: m.unitId,
    troops: Math.max(1, Math.round(m.troops)),
    maxTroops: Math.max(1, Math.round(m.troops)),
    x,
    y,
    formation: m.formation || 'yulin',
    moved: false,
    movedTiles: 0,
    acted: false,
    formationChanged: false,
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
    deputy: m.deputy ? { generalId: m.deputy.id, name: m.deputy.name, stats: { ...m.deputy.stats } } : undefined,
    altUnitId: m.altUnitId,
    extraMoveTiles: m.general.growthMoveBonus || 0,
    baseExtraMoveTiles: m.general.growthMoveBonus || 0,
    forcedMarchUsed: false,
    tacticCooldownTurns: 0,
    level: m.general.level,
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
  moraleBonus?: Partial<Record<'attacker' | 'defender', number>>; // #65：挾天子出征士氣加成（每方士氣 +N）
  originNodeId?: string; // 出征出發城 id：戰敗時生還者歸隊用
  encirclementSides?: number; // 第六輪：圍攻面數（1 = 單面，2+ = 多面圍攻）
  techLevels?: BattleState['techLevels']; // 第十四輪科技
  twoPlayerLocal?: boolean;
  hasPort?: boolean;
  supplyCutSides?: BattleState['supplyCutSides'];
  items?: BattleState['items']; // 第十六輪道具背包
  gridSizeOverride?: 8 | 10; // 第十八輪快速遊玩地圖大小
  quickPlay?: BattleState['quickPlay'];
  isNavalOverride?: boolean; // 第十八輪快速遊玩野戰不是水戰（節點借用 ferry 型別）
}): BattleState {
  const isSiege = params.node.type === 'city' || params.node.type === 'pass';
  const gridSize: 8 | 10 = params.gridSizeOverride ?? (isSiege ? 10 : 8);
  const terrain = generateBattleTerrain(gridSize, isSiege, params.node.battlefieldTheme);
  const elevation = generateBattleElevation(gridSize, terrain);

  // 出生點：限制在棋盤內，且同一場戰鬥不重疊（自訂站位也一樣，滿了就近找空格）
  const usedSpawns = new Set<string>();
  const pickSpawn = (
    prefX: number | undefined,
    prefY: number | undefined,
    defaultX: number,
    defaultY: number
  ): [number, number] => {
    const cx = prefX !== undefined ? Math.max(0, Math.min(gridSize - 1, prefX)) : defaultX;
    const cy = prefY !== undefined ? Math.max(0, Math.min(gridSize - 1, prefY)) : defaultY;
    if (!usedSpawns.has(`${cx},${cy}`)) {
      usedSpawns.add(`${cx},${cy}`);
      return [cx, cy];
    }
    for (let r = 1; r < gridSize * 2; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (Math.abs(dx) + Math.abs(dy) !== r) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gridSize || ny >= gridSize) continue;
          if (usedSpawns.has(`${nx},${ny}`)) continue;
          usedSpawns.add(`${nx},${ny}`);
          return [nx, ny];
        }
      }
    }
    return [cx, cy];
  };

  const units: BattleUnit[] = [];
  params.attackers.forEach((a, idx) => {
    const [x, y] = pickSpawn(a.x, a.y, 1, Math.min(gridSize - 2, 2 + idx * 2));
    units.push(makeBattleUnit('attacker', params.attackerFaction, a, x, y, idx, params.moraleBonus?.attacker ?? 0));
  });

  const presetPositions = params.defensePreset?.gridPositions || [];
  params.defenders.forEach((d, idx) => {
    const custom = presetPositions.find((p) => p.generalId === d.general.id);
    const defaultX = isSiege ? gridSize - 3 : gridSize - 2;
    const defaultY = Math.min(gridSize - 2, 2 + idx * 2);
    const [x, y] = pickSpawn(custom?.x ?? d.x, custom?.y ?? d.y, defaultX, defaultY);
    units.push(makeBattleUnit('defender', params.defenderFaction, d, x, y, idx, params.moraleBonus?.defender ?? 0));
  });

  // 爪黃飛電 aura: surrounding allies +10 morale（#77：排除持有者自身，距離 > 0 才給）
  for (const u of units) {
    if (u.equipment.horse === 'zhuahuang') {
      for (const ally of units) {
        if (ally.side === u.side && ally.id !== u.id && manhattan(u.x, u.y, ally.x, ally.y) <= 2) {
          ally.morale = Math.min(100, ally.morale + 10);
        }
      }
    }
  }

  // 第六輪：圍攻——多面進攻同一座城：攻方傷害 +10%/面（上限 +30%），
  // 守軍每多一面士氣 −5；3 面以上守軍無路可退（noRetreatTurns = 2，保全實力撤退也被擋）。
  const encirclementSides = Math.max(1, Math.min(4, params.encirclementSides ?? 1));
  const encirclementMult =
    encirclementSides >= 2 ? Math.min(1.3, 1 + 0.1 * (encirclementSides - 1)) : 1.0;
  if (encirclementSides >= 2) {
    for (const u of units) {
      if (u.side !== 'defender' || u.troops <= 0) continue;
      u.morale = Math.max(0, u.morale - 5 * (encirclementSides - 1));
      if (encirclementSides >= 3) u.status.noRetreatTurns = 2;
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
    elevation,
    sallyUsed: false,
    lastAllOutAttackTurn: {}, // 第十輪全體攻擊冷卻紀錄
    lastPartialAttackTurn: {}, // 第十輪部分攻擊冷卻紀錄
    windDirection: params.weather === 'wind' ? 'east' : params.node.battlefieldTheme === 'river' ? 'west' : 'calm',
    isNaval: params.isNavalOverride ?? (params.node.battlefieldTheme === 'river' || params.node.type === 'ferry'),
    encirclementSides,
    encirclementMult,
    surrenderedGeneralIds: [],
    turn: 1,
    activeSide: 'attacker',
    weather: params.weather,
    eastWindTurns: 0,
    gateHp: isSiege ? params.node.gateHp : 0,
    maxGateHp: isSiege ? params.node.maxGateHp : 0,
    wallHp: isSiege ? params.node.wallHp : 0,
    maxWallHp: isSiege ? params.node.maxWallHp : 0,
    units,
    // 第八輪：預選玩家方單位（玩家守城時預選守方，不再預選敵方攻城將）
    selectedUnitId:
      units.find((u) => u.side === (params.isAutoAttacker && !params.isAutoDefender ? 'defender' : 'attacker'))?.id || null,
    attackerFaction: params.attackerFaction,
    defenderFaction: params.defenderFaction,
    defenderAiPolicy: params.defensePreset?.aiPolicy || 'hold',
    defenderAllowDuel: params.defensePreset?.allowDuel ?? true,
    defenderTriggers: params.defensePreset?.stratagemTriggers || [],
    isAutoDefender: params.isAutoDefender,
    isAutoAttacker: params.isAutoAttacker,
    originNodeId: params.originNodeId,
    logs: [
      `【開戰】${params.node.name}（${gridSize}×${gridSize} ${params.quickPlay?.battleKind === 'naval' ? '水戰' : isSiege ? '攻城戰' : '野戰'}${params.quickPlay ? `，快速遊玩 ${params.quickPlay.teamSize}對${params.quickPlay.teamSize}，${params.quickPlay.maxTurns} 回合上限` : ''}）`,
      ...(encirclementSides >= 2
        ? [
            `【圍攻】${encirclementSides} 面合圍！攻方傷害 ×${encirclementMult.toFixed(1)}，守軍士氣 -${5 * (encirclementSides - 1)}${encirclementSides >= 3 ? '，守軍無路可退' : ''}！`,
          ]
        : []),
    ],
    fortifications: [],
    fireTiles: [],
    fireShips: [],
    tpEarned: { attacker: 0, defender: 0 },
    techLevels: params.techLevels || {},
    twoPlayerLocal: Boolean(params.twoPlayerLocal),
    quickPlay: params.quickPlay,
    hasPort: Boolean(params.hasPort || (params.isNavalOverride === undefined && params.node.type === 'ferry')),
    supplyCutSides: params.supplyCutSides || {},
    items: params.items || {},
    duel: null,
    finished: false,
    winner: null,
    stratagemHitsByGeneral: {}, // #65：計謀命中計數（按施放武將 id），供雙軌升級任務軌計數
    duelWinsByGeneral: {}, // 單挑勝計數（按獲勝武將 id）：單挑在引擎內結算即記，結算時由 App 寫入任務
  };
}

// 第六輪：援軍加入進行中的戰鬥——另一路人馬（多面圍攻的第二路、遲到的行軍）
// 抵達正在開戰的城池時，不再另開一場戰鬥，而是直接加入同一場戰鬥
// （攻方出生在左側、守方出生在右側，找空格落點；第七輪起晚到援軍會補算圍攻加成）。
export function addBattleReinforcements(
  prev: BattleState,
  side: 'attacker' | 'defender',
  faction: FactionId,
  members: BattleArmyMember[],
  addedSides = 1
): BattleState {
  if (prev.finished || members.length === 0) return prev;
  const state: BattleState = structuredClone(prev);
  const baseIdx = state.units.length;
  members.forEach((m, i) => {
    const spawnX = side === 'attacker' ? 1 : state.gridSize - 3;
    let placed: [number, number] | null = null;
    for (let r = 0; r < state.gridSize * 2 && !placed; r++) {
      for (let dx = -r; dx <= r && !placed; dx++) {
        for (let dy = -r; dy <= r && !placed; dy++) {
          if (Math.abs(dx) + Math.abs(dy) !== r) continue;
          const nx = spawnX + dx;
          const ny = Math.min(state.gridSize - 2, 2 + (baseIdx + i) * 2) + dy;
          if (nx < 0 || ny < 0 || nx >= state.gridSize || ny >= state.gridSize) continue;
          if (state.units.some((u) => u.troops > 0 && u.x === nx && u.y === ny)) continue;
          if (state.terrain[ny][nx] === 'wall') continue;
          placed = [nx, ny];
        }
      }
    }
    const [x, y] = placed ?? [spawnX, 1];
    state.units.push(makeBattleUnit(side, faction, m, x, y, baseIdx + i));
  });
  state.logs.push(
    `【援軍抵達】${members.map((m) => m.general.name).join('、')} 加入戰場（${side === 'attacker' ? '攻方' : '守方'}）！`
  );
  // 第七輪缺口B：晚到援軍補算圍攻——面數增加時傷害倍率與守軍士氣跟著更新，不只算開戰當下
  if (side === 'attacker' && addedSides > 0) {
    const before = state.encirclementSides ?? 1;
    const after = encirclementAfterReinforcement(before, addedSides);
    if (after.sides > before) {
      const extraMorale = after.moralePenalty - 5 * Math.max(0, before - 1);
      state.encirclementSides = after.sides;
      state.encirclementMult = after.mult;
      for (const u of state.units) {
        if (u.side !== 'defender' || u.troops <= 0) continue;
        u.morale = Math.max(0, u.morale - Math.max(0, extraMorale));
        if (after.noRetreat) u.status.noRetreatTurns = Math.max(u.status.noRetreatTurns, 2);
      }
      state.logs.push(`【圍攻補算】援軍形成第 ${after.sides} 面合圍！攻方傷害 ×${after.mult.toFixed(1)}，守軍士氣再 -${Math.max(0, extraMorale)}${after.noRetreat ? '，守軍無路可退' : ''}！`);
    }
  }
  return state;
}

function applyTroopDamage(unit: BattleUnit, dmg: number, logs: string[]): number {
  // 第八輪計謀傷害封頂：單次最多目標目前兵力 40%、絕對上限 6500，
  // 水攻實測 11858 傷不再出現；殘兵 ≤1500 時允許收尾擊破。
  const cap = Math.min(6500, Math.max(Math.round(unit.troops * 0.4), Math.min(unit.troops, 800)));
  const actual = Math.min(unit.troops, cap, Math.max(0, Math.round(dmg)));
  unit.troops -= actual;
  if (unit.troops <= 0 && unit.equipment.horse === 'dilu' && !unit.status.diluUsed) {
    unit.troops = 1;
    unit.status.diluUsed = true;
    logs.push(`【的盧】${unit.generalName} 致命傷保留 1 兵突圍！`);
  }
  return actual;
}

// 第十五輪：埋火球統一引爆——敵軍移動靠近/踩上、出城迎擊、被擊退拉近、
// 或任一方回合結束時仍相鄰，都觸發；範圍內敵軍全受傷並留下火焰格。
function explodeFireball(state: BattleState, fort: NonNullable<BattleState['fortifications']>[number]) {
  if (fort.hp <= 0) return;
  const victims = state.units.filter((u) => u.side !== fort.side && u.troops > 0 && manhattan(fort.x, fort.y, u.x, u.y) <= 1);
  if (!victims.length) return;
  fort.hp = 0;
  for (const u of victims) {
    const before = u.troops;
    const dmg = applyTroopDamage(u, Math.round(u.troops * 0.12) + 300, state.logs);
    u.status.burnTurns = Math.max(u.status.burnTurns, 2);
    state.logs.push(`【埋火球引爆】${u.generalName} 靠近埋火球，損失 ${dmg} 兵（兵力 ${before}→${u.troops}）並灼燒！`);
  }
  if (!(state.fireTiles || []).some((f) => f.x === fort.x && f.y === fort.y)) {
    state.fireTiles = [...(state.fireTiles || []), { x: fort.x, y: fort.y, turns: 2, side: fort.side }];
  }
  state.logs.push(`【埋火球引爆】地面燃起火焰地形（${fort.x},${fort.y}），踩上去會燒傷！`);
}
function triggerAdjacentFireballs(state: BattleState) {
  for (const fort of state.fortifications || []) {
    if (fort.kind === 'fireball' && fort.hp > 0) explodeFireball(state, fort);
  }
}

function changeMorale(unit: BattleUnit, delta: number, allUnits: BattleUnit[]) {
  if (delta < 0 && hasActiveBond(unit, allUnits, 'taoyuan')) return;
  unit.morale = Math.max(0, Math.min(100, unit.morale + delta));
}

// 計謀傷害折算係數（#75）：與普攻同一套防禦公式——目標有效防禦（兵種防 × 統率 × 地形防禦加成
// × 陣形防禦倍率 × 士氣係數 × 穿防／降防），以有效防禦 60 為基準歸一（防 60 時係數 1，防越高傷害越低）。
// ignoreDefRatio：落石專屬武將無視 30% 防禦時傳 0.3。
function stratagemDefenseFactor(
  state: BattleState,
  target: BattleUnit,
  ignoreDefRatio = 0
): number {
  const defDef = UNIT_MAP[target.unitId];
  if (!defDef) return 1;
  const defStats = getEffectiveStats(target, state.units);
  const defTerrain = state.terrain[target.y][target.x];
  let terrainDefBonus = TERRAIN_INFO[defTerrain].defBonus;
  if (defTerrain === 'water' && defDef.category === 'navy') terrainDefBonus = 0.3;
  const defDebuff = target.status.defDebuffTurns > 0 ? target.status.defDebuffRatio : 0;
  const defFormationMult = getFormationDefenseMult(
    target.formation,
    defDef.category,
    target.equipment.book === 'sunzi'
  );
  const effectiveDef =
    defDef.def *
    (1 + defStats.tong / 100) *
    (1 + terrainDefBonus) *
    defFormationMult *
    getMoraleDefenseFactor(target) *
    Math.max(0.3, 1 - ignoreDefRatio - defDebuff);
  return 1.6 / (1 + Math.max(10, effectiveDef) / 100);
}

// 自身／全域計謀（AI 不用這些去打指定目標）：伏兵、借東風、草船、苦肉、激將、金蟬、背水、以逸、反客為主
const SELF_STRATAGEM_IDS = new Set([
  'ambush',
  'east_wind',
  'borrow_arrows',
  'bitter_flesh',
  'goad_morale',
  'escape_gold',
  'back_to_water',
  'wait_at_ease',
  'reverse_host',
]);

export function checkBattleFinished(state: BattleState): BattleState {
  const atkAlive = state.units.some((u) => u.side === 'attacker' && u.troops > 0);
  const defAlive = state.units.some((u) => u.side === 'defender' && u.troops > 0);
  // 第十八輪快速遊玩短版：超過回合上限以剩餘兵力判定，不拖長局。
  const quickTimeout = Boolean(state.quickPlay && state.turn > state.quickPlay.maxTurns && atkAlive && defAlive);
  if (!atkAlive || !defAlive || quickTimeout) {
    const atkRemain = state.units.filter((u) => u.side === 'attacker').reduce((sum, u) => sum + Math.max(0, u.troops), 0);
    const defRemain = state.units.filter((u) => u.side === 'defender').reduce((sum, u) => sum + Math.max(0, u.troops), 0);
    const winner: 'attacker' | 'defender' | 'draw' = quickTimeout
      ? atkRemain === defRemain ? 'draw' : atkRemain > defRemain ? 'attacker' : 'defender'
      : !atkAlive && !defAlive ? 'draw' : atkAlive ? 'attacker' : 'defender';
    if (quickTimeout) {
      // 回合數在換邊時先 +1 才判定（上限 4 會變第 5 回合），結算/記錄一律寫上限值。
      state.turn = state.quickPlay!.maxTurns;
      state.logs.push(`【快速遊玩】已達 ${state.quickPlay!.maxTurns} 回合上限，以剩餘兵力判定：攻方 ${atkRemain}、守方 ${defRemain}。`);
    }
    const attackerLosses = state.units
      .filter((u) => u.side === 'attacker')
      .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);
    const defenderLosses = state.units
      .filter((u) => u.side === 'defender')
      .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);

    // Capture chance for defeated generals (low stamina +40% capture rate)
    // 平手時無人俘虜（雙方同歸於盡，沒人收俘虜）
    // 第六輪：勸降成功的武將必定俘虜，不經隨機判定
    const capturedGeneralIds: string[] = [...(state.surrenderedGeneralIds || [])];
    if (winner !== 'draw') {
      for (const u of state.units) {
        if (u.side !== winner && u.troops <= 0) {
          const stamPct = u.stamina / u.maxStamina;
          const capChance = 0.15 + (stamPct < 0.4 ? 0.4 : 0);
          if (Math.random() < capChance && !u.generalId.startsWith('militia_')) {
            capturedGeneralIds.push(u.generalId);
          }
        }
      }
    }

    state.finished = true;
    state.winner = winner;
    const loot = lootForDefeatedGenerals(state.units, winner);
    state.summary = {
      attackerLosses,
      defenderLosses,
      capturedGeneralIds,
      goldLooted: (winner === 'attacker' ? 200 : winner === 'defender' ? 100 : 0) + loot.gold,
      lootEquipmentId: loot.equipmentId,
      lootEquipmentName: loot.equipmentName,
      lootFromGeneralName: loot.fromGeneralName,
    };
    if (loot.gold > 0) state.logs.push(`【繳獲】打敗名將繳獲 ${loot.gold} 金${loot.equipmentName ? `，並從${loot.fromGeneralName}身上繳獲【${loot.equipmentName}】` : ''}！`);
    state.logs.push(
      winner === 'draw'
        ? `【戰報】雙方同歸於盡，平手！`
        : winner === 'attacker'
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

  unit.movedTiles = manhattan(unit.x, unit.y, tx, ty);
  unit.x = tx;
  unit.y = ty;
  unit.moved = true;
  // 第十四/十五輪埋火球引爆（移動靠近/踩上）+ 火焰地形
  triggerAdjacentFireballs(state);
  if ((state.fireTiles || []).some((f) => f.x === unit.x && f.y === unit.y && f.turns > 0)) {
    const dmg = applyTroopDamage(unit, Math.round(unit.troops * 0.06) + 150, state.logs);
    unit.status.burnTurns = Math.max(unit.status.burnTurns, 1);
    state.logs.push(`【火焰地形】${unit.generalName} 踏入火場，損失 ${dmg} 兵！`);
  }

  // Trigger adjacent enemy ambush (伏兵)
  for (const enemy of state.units) {
    if (enemy.side !== unit.side && enemy.troops > 0 && enemy.status.hidden) {
      if (manhattan(unit.x, unit.y, enemy.x, enemy.y) <= 1) {
        enemy.status.hidden = false;
        const mult =
          enemy.generalId === 'xiahouyuan' || enemy.generalId === 'jiangwei' ? 1.6 : 1.3;
        const fogBonus = battleConditionMods(state.weather, state.night).ambushMult; // 第十九輪大霧/夜戰伏兵加成
        const base = calculatePhysicalDamage(state, enemy, unit).damage;
        const dmg = Math.round(base * mult * fogBonus);
        const dealt = applyTroopDamage(unit, dmg, state.logs);
        unit.status.confusedTurns = Math.max(unit.status.confusedTurns, 1);
        unit.acted = true;
        state.logs.push(`【伏兵觸發】${enemy.generalName} 突襲 ${unit.generalName}，造成 ${dealt} 傷並混亂！`);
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
          unit.status.confusedTurns = Math.max(unit.status.confusedTurns, 1);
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
  if (!unit || unit.acted || unit.troops <= 0 || unit.side !== 'attacker' || unit.side !== state.activeSide || !state.isSiege) {
    return prev;
  }
  const wallCol = state.gridSize - 4;
  const distToWall = Math.abs(wallCol - unit.x);
  const range = getUnitAttackRange(unit, state.terrain[unit.y][unit.x]);
  if (distToWall > range.max || distToWall < range.min) return prev;

  const uDef = UNIT_MAP[unit.unitId];
  if (!uDef) return prev;
  const siegeMult = uDef.siegeMult || 1.0;
  const dmg = Math.round(Math.pow(unit.troops, 0.72) * uDef.atk * 0.14 * siegeMult);

  unit.stamina = Math.max(0, unit.stamina - 3);
  unit.acted = true;

  // 第八輪城門城牆連動：猛攻城門同時震傷城牆（25% 濺傷），
  // 城門被打穿的溢出傷害繼續扣城牆；不再城門快破、城牆還滿血。
  if (state.gateHp > 0) {
    const overflow = Math.max(0, dmg - state.gateHp);
    state.gateHp = Math.max(0, state.gateHp - dmg);
    const wallSplash = Math.round(dmg * 0.25) + overflow;
    state.wallHp = Math.max(0, state.wallHp - wallSplash);
    state.logs.push(
      `【攻城】${unit.generalName} 猛攻城門造成 ${dmg} 傷害（城門剩餘 ${state.gateHp}/${state.maxGateHp}），城牆受震損 ${wallSplash}（城牆剩餘 ${state.wallHp}/${state.maxWallHp}）`
    );
    if (state.gateHp === 0) {
      state.logs.push(`【破門】${state.targetNodeName} 城門已破，攻方可直入城內！`);
    }
  } else if (state.wallHp > 0) {
    state.wallHp = Math.max(0, state.wallHp - dmg);
    state.logs.push(
      `【攻城】${unit.generalName} 轟擊城牆造成 ${dmg} 傷害（城牆剩餘 ${state.wallHp}/${state.maxWallHp}）`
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
  if (!atkDef) return prev;
  atk.stamina = Math.max(0, atk.stamina - 3);
  atk.status.hidden = false;

  const shots = atkDef.isDoubleShot ? 2 : 1;
  let totalDmg = 0;
  for (let i = 0; i < shots; i++) {
    if (def.troops <= 0) break;
    const { damage, isCrit } = calculatePhysicalDamage(state, atk, def, atk.movedTiles || 0);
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

  // 第十四輪 TP：造成傷害賺 TP（每 1000 傷 10 TP）
  state.tpEarned = state.tpEarned || {};
  state.tpEarned[atk.side] = (state.tpEarned[atk.side] || 0) + Math.floor(totalDmg / 100);
  if (totalDmg >= def.maxTroops * 0.25 && def.troops > 0) { def.status.woundedTurns = Math.max(def.status.woundedTurns || 0, 2); state.logs.push(`【負傷】${def.generalName} 重創負傷，攻防下降 2 回合！`); }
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
        const splashDealt = applyTroopDamage(other, splashDmg, state.logs);
        state.logs.push(`【濺射】波及 ${other.generalName} 造成 ${splashDealt} 傷害！`);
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
      const counterDealt = applyTroopDamage(atk, reduced, state.logs);
      state.logs.push(`↳ ${def.generalName} 反擊造成 ${counterDealt} 傷害。`);
    }
  }

  // 白馬義從: can move 1 tile after attack (reset moved if not yet hit-and-run)
  atk.acted = true;
  if (atkDef.isCavArcher) {
    atk.moved = false;
  }

  if (def.troops <= 0) {
    state.logs.push(`【擊破】${def.generalName} 部隊全滅！`);
    atk.status.aweTurns = Math.max(atk.status.aweTurns || 0, 2);
    state.logs.push(`【威風】${atk.generalName} 擊破敵軍威風凜凜，攻防上升 2 回合！`);
    state.tpEarned![atk.side] = (state.tpEarned![atk.side] || 0) + 30;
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
    if (state.eastWindTurns === 0) state.prevWeather = state.weather;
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
    state.logs.push(`【苦肉計】${caster.generalName} 自損 ${loss} 兵，下次計謀必中且無視識破、下次普攻必定暴擊！`);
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
    // #51：非名將分支不再給自己上防禦弱化；統一士氣 100＋下次攻擊增益（kuroActive：下次普攻必定暴擊），名將分支另外回血
    let heal = 0;
    if (isSig) {
      heal = Math.round(caster.maxTroops * 0.15);
      caster.troops = Math.min(caster.maxTroops, caster.troops + heal);
    }
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.logs.push(
      isSig
        ? `【背水一戰】${caster.generalName} 破釜沉舟！士氣直衝 100，下次普攻必定暴擊，並恢復 ${heal} 兵！`
        : `【背水一戰】${caster.generalName} 破釜沉舟！士氣直衝 100，下次普攻必定暴擊！`
    );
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

  // 第八輪：圍城斷糧／掘地道是對城施放，不需點敵軍單位（舊版 range 99／3 卻要求點敵將，
  // 玩家找不到施放入口）。在扣費檢查後直接生效，條件（攻城戰限定）已在下方 targeted 檢查同名邏輯，
  // 這裡先擋野戰，再扣費生效。
  if (stratagemId === 'siege_starve' || stratagemId === 'tunnel') {
    if (!state.isSiege) {
      state.logs.push(`【${sDef.name}】只有攻城戰才能施放，野戰沒有城可打！`);
      return state;
    }
    caster.stamina -= cost;
    caster.acted = true;
    caster.cooldowns[stratagemId] = sDef.cooldown;
    state.stratagemHitsByGeneral[caster.generalId] = (state.stratagemHitsByGeneral[caster.generalId] || 0) + 1;
    if (stratagemId === 'siege_starve') {
      const extraMorale = ['simayi', 'zhugeliang'].includes(caster.generalId) ? 8 : 0;
      for (const u of state.units) {
        if (u.side === caster.side || u.troops <= 0) continue;
        u.stamina = Math.max(0, u.stamina - 20);
        changeMorale(u, -(12 + extraMorale), state.units);
      }
      state.logs.push(`【圍城斷糧】${caster.generalName} 斷絕糧道！守軍全體體力 −20、士氣 −${12 + extraMorale}！`);
    } else {
      const gateDmg = Math.round(state.maxGateHp * 0.2);
      const wallDmg = Math.round(state.maxWallHp * (['dengai', 'caoren'].includes(caster.generalId) ? 0.25 : 0.15));
      state.gateHp = Math.max(0, state.gateHp - gateDmg);
      state.wallHp = Math.max(0, state.wallHp - wallDmg);
      state.logs.push(`【掘地道】${caster.generalName} 地道直通城下！城門 −${gateDmg}（剩 ${state.gateHp}）、城牆 −${wallDmg}（剩 ${state.wallHp}）${state.gateHp <= 0 ? '，城門已被炸開！' : ''}！`);
    }
    caster.status.kuroActive = false;
    return checkBattleFinished(state);
  }

  // Targeted enemy stratagems
  const target = state.units.find((u) => u.id === targetId && u.side !== caster.side && u.troops > 0);
  if (!target) {
    // 目標無效（點到友軍／已陣亡／沒點到部隊）要給理由，舊寫法靜默 return 讓玩家以為按鈕壞了
    state.logs.push(`【${sDef.name}】目標無效：需指定射程 ${sDef.range} 格內的敵軍。`);
    return state;
  }
  const targetDist = manhattan(caster.x, caster.y, target.x, target.y);
  if (targetDist > sDef.range) {
    state.logs.push(`【${sDef.name}】目標超出射程（距離 ${targetDist} 格，射程 ${sDef.range} 格）。`);
    return state;
  }

  // Weather restriction: rain blocks fire unless 遁甲天書
  if (stratagemId === 'fire' && state.weather === 'rain' && !hasDunjia) {
    state.logs.push(`【雨天】大雨滂沱，無法發動火攻！`);
    return state;
  }

  // 十面埋伏／空城計／火燒連營的發動條件在扣費前檢查（條件不符不扣體力、不進冷卻）
  if (stratagemId === 'ten_ambush') {
    const surrounders = state.units.filter(
      (u) => u.side === caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 2
    ).length;
    const req = caster.generalId === 'chengyu' || caster.generalId === 'simayi' ? 2 : 3;
    if (surrounders < req) {
      state.logs.push(`【十面埋伏】需要至少 ${req} 支部隊包圍目標（目前 ${surrounders}）。`);
      return state;
    }
  }
  if (stratagemId === 'empty_fort' && caster.troops >= target.troops * 0.35) {
    state.logs.push(`【空城計】僅能於我方兵力遠低於敵軍時發動。`);
    return state;
  }
  if (stratagemId === 'fire_camps' && state.weather === 'rain' && !hasDunjia) {
    state.logs.push(`【雨天】大雨滂沱，無法發動火燒連營！`);
    return state;
  }
  // 第六輪新計謀的發動條件在扣費前檢查（條件不符不扣體力、不進冷卻）
  if (stratagemId === 'siege_starve' && !state.isSiege) {
    state.logs.push(`【圍城斷糧】只有攻城戰才能圍城斷糧，野戰沒有城可圍！`);
    return state;
  }
  if (stratagemId === 'tunnel' && !state.isSiege) {
    state.logs.push(`【掘地道】只有攻城戰才能掘地道破城，野戰沒有城牆可挖！`);
    return state;
  }
  if (stratagemId === 'surrender' && target.morale >= 45 && target.troops >= target.maxTroops * 0.3) {
    state.logs.push(`【勸降】${target.generalName} 士氣正盛、兵力尚足，現在勸降只會碰壁（需士氣 <45 或兵力 <30%）。`);
    return state;
  }

  caster.stamina -= cost;
  caster.acted = true;
  caster.cooldowns[stratagemId] = sDef.cooldown;

  const { successRate, seeThroughRate } = calculateStratagemChance(caster, target, state.units, stratagemId);
  const isControl = ['taunt', 'confuse', 'false_report', 'slow', 'chain'].includes(stratagemId);

  // #74：識破與成功合併成一次擲骰。一次 roll 切三段：[0, 成功率×(1−識破率)) 成功；
  // [成功率×(1−識破率), 成功率) 識破；[成功率, 1) 單純失敗。實際成功率 = successRate × (1 − 識破率)。
  const effectiveRate = successRate * (1 - seeThroughRate);
  const roll = Math.random();
  // 第六輪：勸降必成條件——目標士氣崩潰（≤20）且殘兵（≤10%）時不用擲骰，直接投降
  const surrenderGuaranteed =
    stratagemId === 'surrender' && target.morale <= 20 && target.troops <= target.maxTroops * 0.1;
  if (roll >= effectiveRate && !surrenderGuaranteed) {
    const seenThrough = roll < successRate;
    if (seenThrough) {
      state.logs.push(`【識破】${target.generalName} 識破了 ${caster.generalName} 的 ${sDef.name}！`);
      // Sima Yi reflects control stratagems
      if (target.generalId === 'simayi' && isControl) {
        caster.status.confusedTurns = 1;
        state.logs.push(`【司馬懿反制】控制計謀反彈，${caster.generalName} 反遭混亂！`);
      }
    } else {
      state.logs.push(`【計謀失敗】${caster.generalName} 對 ${target.generalName} 施放 ${sDef.name} 未命中。`);
    }
    caster.status.kuroActive = false;
    return state;
  }

  // #65：計謀命中計數（雙軌升級任務軌）。能走到這裡表示目標計謀擲骰成功（識破／失敗分支已 return）；自身增益類計謀不經擲骰，不計入命中
  state.stratagemHitsByGeneral[caster.generalId] = (state.stratagemHitsByGeneral[caster.generalId] || 0) + 1;

  const duduBoost = hasActiveBond(caster, state.units, 'wu_dudu') ? 1.2 : 1.0;

  if (stratagemId === 'restrain_morale') {
    const sig = ['zhugeliang', 'simayi', 'luxun'].includes(caster.generalId);
    const drop = sig ? 35 : 25;
    const before = target.morale;
    changeMorale(target, -drop, state.units);
    target.stamina = Math.max(0, target.stamina - 10);
    state.logs.push(`【牽制】${caster.generalName} 牽制 ${target.generalName}，士氣 ${before}→${target.morale}（-${drop}）、體力 -10${target.morale < 30 ? '，士氣低落防禦下降' : ''}！`);
  } else if (stratagemId === 'taunt') {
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
    // #6：人類玩家被挑釁時寫日誌提示（被挑釁的部隊必須優先攻擊挑釁者；AI 的強制執行在 runAiBattleTurn）
    const humanTargets = targets.filter(
      (t) => (t.side === 'attacker' && !state.isAutoAttacker) || (t.side === 'defender' && !state.isAutoDefender)
    );
    if (humanTargets.length > 0) {
      state.logs.push(`【挑釁】${humanTargets.map((t) => t.generalName).join('、')} 被挑釁，必須優先攻擊 ${caster.generalName}！`);
    }
  } else if (stratagemId === 'slow') {
    target.status.slowedTurns = 2;
    if (caster.generalId === 'haozhao') changeMorale(target, -15, state.units);
    state.logs.push(`【緩兵之計】${target.generalName} 移速減半 2 回合！`);
  } else if (stratagemId === 'fire') {
    const isMaster = ['zhouyu', 'luxun', 'huangyueying'].includes(caster.generalId);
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
      if (tDef?.isFireWeak) mult *= 2.0;
      if (state.eastWindTurns > 0) mult *= 2.0;
      mult = Math.min(mult, 3.0); // #75：火攻總倍率上限 3.0
      const dmg = Math.round(((220 + cStats.zhi * 4.5) * 10) * mult * stratagemDefenseFactor(state, t));
      const dealt = applyTroopDamage(t, dmg, state.logs);
      t.status.burnTurns = Math.max(t.status.burnTurns, isMaster ? 3 : 2);
      state.logs.push(`【火攻】${t.generalName} 遭烈火焚燒，損失 ${dealt} 兵並持續灼燒！`); state.fireTiles=[...(state.fireTiles||[]),{x:t.x,y:t.y,turns:2,side:caster.side}];
    }
  } else if (stratagemId === 'rockfall') {
    // 落石：signatureDesc「王平／鄧艾／馬謖：無視目標 30% 防禦」——只有專屬武將無視 30% 防禦（#75 折算時傳入）
    const ignoreDef = ['wangping', 'dengai', 'masu'].includes(caster.generalId) ? 0.3 : 0;
    const dmg = Math.round(((240 + cStats.zhi * 4.2) * 10) * 1.3 * stratagemDefenseFactor(state, target, ignoreDef));
    const dealt = applyTroopDamage(target, dmg, state.logs);
    if (Math.random() < 0.4) target.status.confusedTurns = 1;
    state.logs.push(`【落石】巨石轟擊 ${target.generalName} 造成 ${dealt} 傷害！`);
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
    // 水攻荀攸加成：signatureDesc「關羽／荀攸：無視 50% 識破＋武力額外增傷」兩人共用（識破減半在 calculateStratagemChance）
    const sigWuBonus =
      caster.generalId === 'guanyu' || caster.generalId === 'xunyou' ? cStats.wu * 2.5 : 0;
    const dmg = Math.round(((260 + cStats.zhi * 4.5 + sigWuBonus) * 10) * mult * stratagemDefenseFactor(state, target));
    const dealt = applyTroopDamage(target, dmg, state.logs);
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
    state.logs.push(`【水攻】大水淹沒 ${target.generalName}，造成 ${dealt} 傷並擊退減速！`);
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
      if (caster.generalId === 'jiaxu' || caster.generalId === 'zhonghui') {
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
    changeMorale(target, -40, state.units);
    target.status.noRetreatTurns = 2;
    state.logs.push(`【十面埋伏】${target.generalName} 陷入重圍，士氣 -40 且 2 回合無法撤退！`);
  } else if (stratagemId === 'empty_fort') {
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
      const dmg = Math.round(((200 + cStats.zhi * 4.0) * 10) * (isSig ? 1.2 : 1.0) * stratagemDefenseFactor(state, t));
      applyTroopDamage(t, dmg, state.logs);
      t.status.burnTurns = Math.max(t.status.burnTurns, 3);
      t.status.defDebuffTurns = 2;
      t.status.defDebuffRatio = 0.2;
    }
    state.logs.push(`【毒煙攻】瘴氣籠罩 ${hitTargets.map((t) => t.generalName).join('、')}，持續中毒且防禦 -20%！`);
  } else if (stratagemId === 'night_raid') {
    const isSig = ['ganning', 'zhangliao', 'weiyan'].includes(caster.generalId);
    const base = calculatePhysicalDamage(state, caster, target, caster.movedTiles || 0).damage;
    const dmg = Math.round(base * (isSig ? 1.65 : 1.35));
    const dealt = applyTroopDamage(target, dmg, state.logs);
    changeMorale(target, -15, state.units);
    target.status.noCounterTurns = 1;
    state.logs.push(`【劫營奇襲】${caster.generalName} 突襲 ${target.generalName} 造成 ${dealt} 傷並降士氣 15！`);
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
    const isSig = caster.generalId === 'luxun' || caster.generalId === 'zhouyu';
    const hitTargets = state.units.filter(
      (u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 2
    );
    for (const t of hitTargets) {
      const tDef = UNIT_MAP[t.unitId];
      let mult = 1.35 * duduBoost;
      if (state.terrain[t.y][t.x] === 'forest') mult *= isSig ? 1.5 : 1.3;
      if (tDef?.isFireWeak) mult *= 2.0;
      if (state.eastWindTurns > 0) mult *= 2.0;
      mult = Math.min(mult, 3.0); // 火攻總倍率上限 3.0（比照火攻）
      const dmg = Math.round(((250 + cStats.zhi * 4.8) * 10) * mult * stratagemDefenseFactor(state, t));
      applyTroopDamage(t, dmg, state.logs);
      t.status.burnTurns = Math.max(t.status.burnTurns, 3);
      if (isSig) changeMorale(t, -20, state.units);
    }
    state.logs.push(`【火燒連營】烈焰吞噬 ${hitTargets.map((t) => t.generalName).join('、')} 連營！`);
  } else if (stratagemId === 'attack_heart') {
    const isSig = ['zhugeliang', 'masu', 'lusu'].includes(caster.generalId);
    changeMorale(target, -35, state.units);
    const ratio = isSig ? 0.2 : 0.12;
    const defected = applyTroopDamage(target, Math.round(target.troops * ratio), state.logs);
    caster.troops = Math.min(caster.maxTroops, caster.troops + defected);
    state.logs.push(`【攻心計】瓦解 ${target.generalName} 士氣 -35，策反 ${defected} 兵歸降我軍！`);
  } else if (stratagemId === 'loot_in_fire') {
    const vulnerable = target.status.burnTurns > 0 || target.status.confusedTurns > 0 || target.morale < 50;
    const mult = vulnerable ? 1.7 : 1.25;
    const base = calculatePhysicalDamage(state, caster, target, 0).damage;
    const dmg = Math.round(base * mult);
    const dealt = applyTroopDamage(target, dmg, state.logs);
    if (['caocao', 'ganning', 'dongzhuo'].includes(caster.generalId)) {
      changeMorale(caster, 10, state.units);
    }
    state.logs.push(`【趁火打劫】${caster.generalName} 趁亂重創 ${target.generalName} 造成 ${dealt} 傷！`);
  } else if (stratagemId === 'eight_gates') {
    const isSig = ['caoren', 'xushu', 'zhugeliang'].includes(caster.generalId);
    const hitTargets = state.units.filter(
      (u) => u.side !== caster.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) <= 1
    );
    for (const t of hitTargets) {
      const dmg = Math.round(((210 + cStats.zhi * 3.8) * 10) * 1.1 * stratagemDefenseFactor(state, t));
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
      const dmg = Math.round(((270 + cStats.zhi * 5.0) * 10) * 1.5 * rainMult * stratagemDefenseFactor(state, t));
      applyTroopDamage(t, dmg, state.logs);
      changeMorale(t, -15, state.units);
      if (Math.random() < 0.5) t.status.confusedTurns = 1;
    }
    state.logs.push(`【呼風喚雷】天雷轟落，重創 ${hitTargets.map((t) => t.generalName).join('、')}！`);
  } else if (stratagemId === 'siege_starve') {
    // 圍城斷糧：攻城戰全體守軍體力 −20、士氣 −12（司馬懿／諸葛亮：士氣額外 −8）
    const extraMorale = ['simayi', 'zhugeliang'].includes(caster.generalId) ? 8 : 0;
    for (const u of state.units) {
      if (u.side === caster.side || u.troops <= 0) continue;
      u.stamina = Math.max(0, u.stamina - 20);
      changeMorale(u, -(12 + extraMorale), state.units);
    }
    state.logs.push(`【圍城斷糧】${caster.generalName} 斷絕糧道！守軍全體體力 −20、士氣 −${12 + extraMorale}！`);
  } else if (stratagemId === 'tunnel') {
    // 掘地道：城門 −20% 上限、城牆 −15% 上限（鄧艾／曹仁：城牆額外 −10%）
    const gateDmg = Math.round(state.maxGateHp * 0.2);
    const wallDmg = Math.round(state.maxWallHp * (['dengai', 'caoren'].includes(caster.generalId) ? 0.25 : 0.15));
    state.gateHp = Math.max(0, state.gateHp - gateDmg);
    state.wallHp = Math.max(0, state.wallHp - wallDmg);
    state.logs.push(`【掘地道】${caster.generalName} 地道直通城下！城門 −${gateDmg}、城牆 −${wallDmg}${state.gateHp <= 0 ? '，城門已被炸開！' : ''}！`);
  } else if (stratagemId === 'feigned_retreat') {
    // 詐敗誘敵：目標被引向我方最多 2 格、防禦 −25% 2 回合（趙雲／張遼：目標額外混亂 1 回合）。
    // 第十七輪修復：每步選能縮短與施法者距離的相鄰空格（斜向也拉得動）；
    // 貼身或被擋拉不動時日誌明寫原因，不再只寫防禦 −25% 讓玩家以為沒生效。
    const startX = target.x;
    const startY = target.y;
    let movedSteps = 0;
    let blockReason = '';
    for (let step = 0; step < 2; step++) {
      const distNow = manhattan(target.x, target.y, caster.x, caster.y);
      if (distNow <= 1) {
        blockReason = `已貼身（距離 1 格），再拉會撞上${caster.generalName}，拉不動`;
        break;
      }
      const candidates = [
        { x: target.x + Math.sign(caster.x - target.x), y: target.y },
        { x: target.x, y: target.y + Math.sign(caster.y - target.y) },
      ].filter((c, i, arr) => arr.findIndex((o) => o.x === c.x && o.y === c.y) === i);
      const open = candidates.find((c) =>
        c.x >= 0 && c.y >= 0 && c.x < state.gridSize && c.y < state.gridSize &&
        state.terrain[c.y][c.x] !== 'wall' &&
        manhattan(c.x, c.y, caster.x, caster.y) < distNow &&
        !state.units.some((u) => u.troops > 0 && u.x === c.x && u.y === c.y));
      if (!open) {
        const blocker = candidates
          .map((c) => state.units.find((u) => u.troops > 0 && u.x === c.x && u.y === c.y))
          .find(Boolean);
        const wallBlock = candidates.some((c) => c.x >= 0 && c.y >= 0 && c.x < state.gridSize && c.y < state.gridSize && state.terrain[c.y][c.x] === 'wall');
        blockReason = blocker
          ? `被${blocker.generalName}擋住去路`
          : wallBlock
            ? '被城牆擋住去路'
            : '前方沒有可走的空格';
        break;
      }
      target.x = open.x;
      target.y = open.y;
      movedSteps++;
    }
    target.status.defDebuffTurns = 2;
    target.status.defDebuffRatio = 0.25;
    if (['zhaoyun', 'zhangliao'].includes(caster.generalId)) target.status.confusedTurns = 1;
    const pullText = movedSteps > 0
      ? `${target.generalName} 被引向我方 ${movedSteps} 格（(${startX},${startY})→(${target.x},${target.y})）${blockReason ? `，再拉${blockReason}` : ''}`
      : `${target.generalName} ${blockReason || '拉不動'}，位置不變`;
    state.logs.push(`【詐敗誘敵】${caster.generalName} 假裝敗退，${pullText}！防禦 −25% 2 回合！`);
  } else if (stratagemId === 'raid_supply') {
    // 劫糧道：目標體力 −30、士氣 −8（許攸／張郃：體力額外 −10）
    const extraStam = ['xuyou', 'zhanghe'].includes(caster.generalId) ? 10 : 0;
    target.stamina = Math.max(0, target.stamina - (30 + extraStam));
    changeMorale(target, -8, state.units);
    state.logs.push(`【劫糧道】${caster.generalName} 劫斷糧道！${target.generalName} 體力 −${30 + extraStam}、士氣 −8！`);
  } else if (stratagemId === 'surrender') {
    // 勸降：目標士氣低或兵力殘時投降——當場投降（部隊解散、武將戰後必定俘虜）。
    // 成功率由通用擲骰決定（劉備／諸葛亮專屬加成在 calculateStratagemChance 的 signature 規則外，
    // 這裡再補：專屬武將勸降時目標士氣額外 −10，讓下一回合更容易再勸）
    const isSig = ['liubei', 'zhugeliang'].includes(caster.generalId);
    target.troops = 0;
    if (!target.generalId.startsWith('militia_') && !state.surrenderedGeneralIds.includes(target.generalId)) {
      state.surrenderedGeneralIds.push(target.generalId);
    }
    state.logs.push(`【勸降】${target.generalName} 開城投降！${isSig ? '（仁德／臥龍之名，敵軍心服）' : ''}`);
  } else if (stratagemId === 'challenge') {
    // 叫陣：目標被挑釁、士氣 −10，我方士氣 +10；想真打就再點「發起單挑」
    const extraMorale = ['zhangfei', 'machao'].includes(caster.generalId) ? 5 : 0;
    target.status.tauntedById = caster.id;
    changeMorale(target, -(10 + extraMorale), state.units);
    changeMorale(caster, 10, state.units);
    state.logs.push(`【叫陣】${caster.generalName} 陣前指名單挑！${target.generalName} 士氣 −${10 + extraMorale}、被挑釁；想真打就點「發起單挑」！`);
  }

  caster.status.kuroActive = false;
  return checkBattleFinished(state);
}

// 第六輪：變陣本身不會攻擊，就只是變陣而已。
// 舊寫法（檢查報告第 55 條的反面）：變陣設 acted = true，變完就不能攻擊，
// 玩家得在「變陣」和「攻擊」之間二選一。現在改成：變陣是一個獨立的非攻擊動作——
// 耗體 5、每回合限變一次（formationChanged），不設 acted，變完陣還能照常移動、攻擊、
// 放計謀；要發號施令必須自己再按攻擊或攻城，變陣絕不會自動開打。
export function switchUnitFormation(prev: BattleState, unitId: string, formation: FormationId): BattleState {
  const state: BattleState = structuredClone(prev);
  const u = state.units.find((x) => x.id === unitId);
  if (!u || u.side !== state.activeSide || u.troops <= 0) return prev;
  if (u.formationChanged) return prev; // 每回合只能變陣一次
  if (u.formation === formation) return prev;
  if (formation === 'bagua' && getEffectiveStats(u, state.units).zhi < 85) return prev;
  if (u.stamina < 5) return prev;
  u.formation = formation;
  u.stamina -= 5;
  u.formationChanged = true;
  state.logs.push(`${u.generalName} 變陣為【${FORMATIONS[formation]?.name || formation}】（耗體 5，本回合已變陣 1 次；變陣不攻擊，請再按攻擊／攻城下令）。`);
  return state;
}

// ===== 5-ROUND DUEL =====
export function startBattleDuel(prev: BattleState, attackerId: string, defenderId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const atk = state.units.find((u) => u.id === attackerId);
  const def = state.units.find((u) => u.id === defenderId);
  if (!atk || !def || atk.acted || manhattan(atk.x, atk.y, def.x, def.y) !== 1) return prev;
  // 單挑只能由行動方對相鄰敵軍發起，雙方須存活，且場上無進行中的單挑
  if (atk.side === def.side || atk.troops <= 0 || def.troops <= 0) return prev;
  if (atk.side !== state.activeSide) return prev;
  if (state.duel) return prev;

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
    attackerFightingSpirit: 30, defenderFightingSpirit: 30,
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
  const aiMoves: DuelMove[] = ['heavy', 'defend', 'counter'];
  if (d.defenderStamina >= 20 && (d.defenderFightingSpirit || 0) >= 30) aiMoves.push('ultimate');
  if (!d.defenderTrickUsed && d.defenderHp < d.defenderMaxHp * 0.4) aiMoves.push('trick');
  const aiMove = aiMoves[Math.floor(Math.random() * aiMoves.length)];

  let aMove = playerMove;
  if (aMove === 'ultimate' && (d.attackerStamina < 20 || (d.attackerFightingSpirit || 0) < 30)) aMove = 'heavy';
  if (aMove === 'trick' && (d.attackerTrickUsed || d.attackerHp >= d.attackerMaxHp * 0.4)) aMove = 'heavy';

  const baseA = Math.round(18 + d.attackerWu * 0.75);
  const baseD = Math.round(18 + d.defenderWu * 0.75);

  let dmgToD = 0;
  let dmgToA = 0;

  if (aMove === 'ultimate') { d.attackerStamina = Math.max(0, d.attackerStamina - 20); d.attackerFightingSpirit = Math.max(0, (d.attackerFightingSpirit || 0) - 30); }
  if (aiMove === 'ultimate') { d.defenderStamina = Math.max(0, d.defenderStamina - 20); d.defenderFightingSpirit = Math.max(0, (d.defenderFightingSpirit || 0) - 30); }
  if (aMove === 'trick') d.attackerTrickUsed = true;
  if (aiMove === 'trick') d.defenderTrickUsed = true;

  // RPS resolution
  if (aMove === 'trick') {
    dmgToD = Math.round(baseA * 1.5);
  } else if (aMove === 'counter') {
    // 反擊剋猛攻、被必殺剋、對防禦小傷（相剋：猛攻>必殺? 必殺破防禦、防禦反猛攻、反擊剋猛攻、猛攻打斷必殺）
    if (aiMove === 'heavy') dmgToD = Math.round(baseA * 1.15);
    else if (aiMove === 'ultimate') dmgToD = Math.round(baseA * 0.3);
    else if (aiMove === 'defend') dmgToD = Math.round(baseA * 0.5);
    else dmgToD = Math.round(baseA * 0.9);
  } else if (aMove === 'heavy') {
    if (aiMove === 'defend') {
      dmgToD = Math.round(baseA * 0.4);
      dmgToA += Math.round(baseD * 0.65); // counter
    } else if (aiMove === 'counter') {
      dmgToD = Math.round(baseA * 0.55);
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
  } else if (aiMove === 'counter') {
    if (aMove === 'heavy') dmgToA += Math.round(baseD * 1.15);
    else if (aMove === 'ultimate') dmgToA += Math.round(baseD * 0.3);
    else if (aMove === 'defend') dmgToA += Math.round(baseD * 0.5);
    else dmgToA += Math.round(baseD * 0.9);
  } else if (aiMove === 'heavy') {
    if (aMove === 'defend') {
      dmgToA += Math.round(baseD * 0.4);
      dmgToD += Math.round(baseA * 0.65);
    } else if (aMove === 'counter') {
      dmgToA += Math.round(baseD * 0.55);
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

  // 防禦對必殺／暗器減傷 30%（0.7 倍，#49）；重攻對防禦的 0.4 倍已在上方算過，維持不變
  if (aMove === 'defend' && (aiMove === 'ultimate' || aiMove === 'trick')) {
    dmgToA = Math.round(dmgToA * 0.7);
  }
  if (aiMove === 'defend' && (aMove === 'ultimate' || aMove === 'trick')) {
    dmgToD = Math.round(dmgToD * 0.7);
  }

  // 青龍偃月刀 first hit crit
  if (d.round === 1 && d.attackerHasQinglong && dmgToD > 0) dmgToD = Math.round(dmgToD * 1.4);
  if (d.round === 1 && d.defenderHasQinglong && dmgToA > 0) dmgToA = Math.round(dmgToA * 1.4);

  d.defenderHp = Math.max(0, d.defenderHp - dmgToD);
  d.attackerHp = Math.max(0, d.attackerHp - dmgToA);
  // 鬥志：挨打 +20、防禦/反擊成功 +15
  d.attackerFightingSpirit = Math.min(100, (d.attackerFightingSpirit || 0) + (dmgToA > 0 ? 20 : 0) + ((aMove === 'defend' || aMove === 'counter') && dmgToD > 0 ? 15 : 0));
  d.defenderFightingSpirit = Math.min(100, (d.defenderFightingSpirit || 0) + (dmgToD > 0 ? 20 : 0) + ((aiMove === 'defend' || aiMove === 'counter') && dmgToA > 0 ? 15 : 0));

  const label: Record<DuelMove, string> = {
    heavy: '猛攻',
    defend: '防禦',
    counter: '反擊',
    ultimate: '必殺',
    trick: '暗器/拖刀計',
  };
  d.logs.push(
    `第 ${d.round} 回合：${d.attackerName}[${label[aMove]}] vs ${d.defenderName}[${label[aiMove]}] → 敵受 ${dmgToD} 傷、我受 ${dmgToA} 傷（基礎傷依武力：我 ${baseA}／敵 ${baseD}，再乘招式相剋；武力差越大越明顯）`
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
      // 單挑勝直接記在引擎（結算時由 App 寫入任務）：舊寫法只靠關閉視窗回報，
      // 戰鬥因單挑傷害結束、玩家先點「確認戰果」時視窗回報走不到，勝場就丟了
      state.duelWinsByGeneral[atkUnit.generalId] =
        (state.duelWinsByGeneral[atkUnit.generalId] || 0) + 1;
      for (const u of state.units) {
        if (u.side === atkUnit.side) changeMorale(u, 20, state.units);
        else changeMorale(u, -30, state.units);
      }
      defUnit.stamina = 0;
      atkUnit.stamina = Math.max(0, d.attackerStamina); // 勝者把單挑剩餘體力帶回戰場
      defUnit.status.woundedTurns = 3; atkUnit.status.aweTurns = 3; applyTroopDamage(defUnit, Math.round(defUnit.troops * 0.35), state.logs); state.logs.push(`【單挑大損】${defUnit.generalName} 部隊大損並負傷，${atkUnit.generalName} 威風凜凜！`);
    } else if (d.winner === 'defender' && atkUnit && defUnit) {
      d.logs.push(`【單挑敗】${d.defenderName} 勝出！我軍士氣-30，敵軍士氣+20！`);
      state.duelWinsByGeneral[defUnit.generalId] =
        (state.duelWinsByGeneral[defUnit.generalId] || 0) + 1;
      for (const u of state.units) {
        if (u.side === defUnit.side) changeMorale(u, 20, state.units);
        else changeMorale(u, -30, state.units);
      }
      atkUnit.stamina = 0;
      defUnit.stamina = Math.max(0, d.defenderStamina); // 勝者把單挑剩餘體力帶回戰場
      atkUnit.status.woundedTurns = 3; defUnit.status.aweTurns = 3; applyTroopDamage(atkUnit, Math.round(atkUnit.troops * 0.35), state.logs); state.logs.push(`【單挑大損】${atkUnit.generalName} 部隊大損並負傷，${defUnit.generalName} 威風凜凜！`);
    } else {
      // 平手：雙方把單挑剩餘體力帶回戰場
      if (atkUnit) atkUnit.stamina = Math.max(0, d.attackerStamina);
      if (defUnit) defUnit.stamina = Math.max(0, d.defenderStamina);
      if (d.attackerHp <= 0 && d.defenderHp <= 0) {
        d.logs.push(`【平手】第 ${d.round} 回合同歸於盡！`);
      } else {
        d.logs.push(`【平手】大戰 ${d.round} 回合不分勝負。`);
      }
    }
    state.logs.push(d.logs[d.logs.length - 1]);
  } else {
    d.round += 1;
  }

  return checkBattleFinished(state);
}

export function closeDuelModal(prev: BattleState): BattleState {
  const d = prev.duel;
  // 單挑已打完才可安靜關窗；未打完關窗算發起方棄權（#72）
  if (!d || d.finished) return { ...prev, duel: null };
  const state: BattleState = structuredClone(prev);
  const duel = state.duel!;
  duel.finished = true;
  duel.winner = 'defender';
  const atkUnit = state.units.find((u) => u.id === duel.attackerUnitId);
  const defUnit = state.units.find((u) => u.id === duel.defenderUnitId);
  duel.logs.push(`【單挑棄權】${duel.attackerName} 關閉單挑視窗棄權，判 ${duel.defenderName} 獲勝！`);
  if (atkUnit && defUnit) {
    // 比照單挑敗方結算：守方士氣 +20、攻方士氣 -30，敗方體力歸零、勝方帶回單挑剩餘體力，敗方損兵 25%
    for (const u of state.units) {
      if (u.side === defUnit.side) changeMorale(u, 20, state.units);
      else changeMorale(u, -30, state.units);
    }
    atkUnit.stamina = 0;
    defUnit.stamina = Math.max(0, duel.defenderStamina);
    applyTroopDamage(atkUnit, Math.round(atkUnit.troops * 0.25), state.logs);
  }
  state.logs.push(duel.logs[duel.logs.length - 1]);
  state.duel = null;
  return checkBattleFinished(state);
}

export function beginSideTurn(prev: BattleState): BattleState {
  let state: BattleState = structuredClone(prev);
  if (state.finished) return state;

  // #6：挑釁者死亡／離場就清除挑釁（雙方都清；人類被挑釁的單位也在此解除）
  for (const u of state.units) {
    if (
      u.status.tauntedById &&
      !state.units.some((o) => o.id === u.status.tauntedById && o.troops > 0)
    ) {
      u.status.tauntedById = null;
      state.logs.push(`【挑釁解除】${u.generalName} 的挑釁者已離場，不再受挑釁。`);
    }
  }

  const nextSide: 'attacker' | 'defender' =
    state.activeSide === 'attacker' ? 'defender' : 'attacker';

  // #53：緩速／連環在受影響單位的回合結束時才扣 1（2 回合就真的影響 2 個回合）
  const prevSide = state.activeSide;
  round14EndOfSide(state, prevSide); // 第十四輪工事齊射/火焰/火船/鼓樂
  for (const u of state.units) {
    if (u.side !== prevSide || u.troops <= 0) continue;
    if (u.status.slowedTurns > 0) u.status.slowedTurns -= 1;
    if (u.status.chainedTurns > 0) u.status.chainedTurns -= 1;
  }

  if (nextSide === 'attacker') {
    state.turn += 1;
    if (state.eastWindTurns > 0) {
      state.eastWindTurns -= 1;
      if (state.eastWindTurns === 0) {
        // 東風結束還原借東風前的天氣（不是一律變晴天）
        state.weather = state.prevWeather ?? 'sunny';
        state.prevWeather = undefined;
      }
    }
  }
  state.activeSide = nextSide;

  // 第十四輪港口收益/糧道：暢通回兵回氣，斷糧扣兵扣氣（科技糧道整備加強/減損）
  {
    const cut = Boolean(state.supplyCutSides?.[nextSide]);
    const logi = state.techLevels?.[nextSide]?.logistics || 0;
    for (const u of state.units) {
      if (u.side !== nextSide || u.troops <= 0) continue;
      if (cut) {
        const before = u.troops;
        const loss = Math.round(u.troops * (logi > 0 ? 0.01 : 0.02));
        const dealt = applyTroopDamage(u, loss, state.logs);
        u.stamina = Math.max(0, u.stamina - 5); changeMorale(u, -5, state.units);
        state.logs.push(`【斷糧】${u.generalName} 糧道被斷，損失 ${dealt} 兵（兵力 ${before}→${u.troops}）、氣力 -5、士氣 -5。`);
      } else if (state.hasPort || nextSide === 'defender') {
        // 第十五輪：回兵逐隊寫日誌。舊版守方每回合默默回 1%（5 萬守軍回 500），
        // 剛好抵銷箭樓齊射 500，帳看起來像工事沒扣兵。
        const before = u.troops;
        const heal = Math.min(u.maxTroops - u.troops, Math.round(u.maxTroops * 0.01 * (1 + 0.5 * logi)));
        if (heal > 0) u.troops += heal;
        const staminaGain = Math.round(5 * (1 + 0.5 * logi));
        u.stamina = Math.min(u.maxStamina, u.stamina + staminaGain);
        const label = state.hasPort ? '港口補給' : state.isSiege ? '守城補給' : '野戰糧道補給';
        state.logs.push(`【${label}】${u.generalName} 糧道暢通，回兵 ${heal}（兵力 ${before}→${u.troops}）、氣力 +${staminaGain}。`);
      }
    }
  }
  // Tick start-of-turn effects for active side
  for (const u of state.units) {
    if (u.side !== nextSide || u.troops <= 0) continue;
    u.moved = false;
    u.movedTiles = 0;
    u.acted = false;
    u.extraMoveTiles = u.baseExtraMoveTiles || 0; // 第十九輪養成移動加成保留
    u.forcedMarchUsed = false;
    if ((u.tacticCooldownTurns || 0) > 0) u.tacticCooldownTurns = (u.tacticCooldownTurns || 0) - 1;
    if ((u.status.woundedTurns || 0) > 0) { u.status.woundedTurns = (u.status.woundedTurns || 0) - 1; u.stamina = Math.max(0, u.stamina - 3); }
    if ((u.status.aweTurns || 0) > 0) u.status.aweTurns = (u.status.aweTurns || 0) - 1;
    u.formationChanged = false; // 第六輪：新回合可以再變一次陣
    // Stamina -4 per battlefield turn
    u.stamina = Math.max(0, u.stamina - 4);
    // Cooldowns
    for (const k of Object.keys(u.cooldowns)) {
      if (u.cooldowns[k] > 0) u.cooldowns[k] -= 1;
    }
    // Burn DoT (8% troops, #69：拿掉最低 30 傷，burn = max(1, round(troops × 0.08)))
    if (u.status.burnTurns > 0) {
      const burn = Math.max(1, Math.round(u.troops * 0.08));
      const dealt = applyTroopDamage(u, burn, state.logs);
      u.status.burnTurns -= 1;
      state.logs.push(`【灼燒】${u.generalName} 損失 ${dealt} 兵。`);
    }
    if (u.status.confusedTurns > 0) {
      u.status.confusedTurns -= 1;
      u.moved = true;
      u.acted = true;
    }
    // 緩速／連環不在回合開始扣，改在該單位回合結束時扣（見上方，#53）
    if (u.status.defDebuffTurns > 0) u.status.defDebuffTurns -= 1;
    if (u.status.noRetreatTurns > 0) u.status.noRetreatTurns -= 1;
    if (u.status.noCounterTurns > 0) u.status.noCounterTurns -= 1;
    u.status.caochuanActive = false;

    // Morale 0 => Rout! Retreat 2 tiles & -15% troops（目的地是牆或有人就原地不動，只扣兵）
    if (u.morale <= 0 && u.troops > 0) {
      const loss = Math.round(u.troops * 0.15);
      applyTroopDamage(u, loss, state.logs);
      const dir = u.side === 'attacker' ? -1 : 1;
      const nx = u.x + dir * 2;
      if (
        nx >= 0 &&
        nx < state.gridSize &&
        state.terrain[u.y][nx] !== 'wall' &&
        !state.units.some((o) => o.troops > 0 && o.x === nx && o.y === u.y)
      ) {
        u.x = nx;
      }
      u.morale = 20;
      u.moved = true;
      u.acted = true;
      state.logs.push(`【潰逃】${u.generalName} 士氣歸零潰逃，額外損失 ${loss} 兵！`);
    }
  }

  return state;
}

export function endBattleSideTurn(prev: BattleState): BattleState {
  let state = beginSideTurn(prev);
  if (state.finished) return state;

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

// 第五輪：出城迎擊——守軍不再只能待在城裡被打。
// 單支部隊出城：守方單位從城牆後經城門走到城牆外一格（x = wallCol - 1），
// 本回合移動算用掉、但還能攻擊。玩家手動守城時用按鈕觸發，AI 守軍由 trySallyOut 觸發。
export function sallyOutUnit(prev: BattleState, unitId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  if (!state.isSiege || state.finished) return prev;
  const wallCol = state.gridSize - 4;
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || unit.side !== 'defender' || unit.troops <= 0 || unit.moved || unit.acted) return prev;
  if (unit.x < wallCol) return prev; // 已經在城外，不用再出城
  const destX = wallCol - 1;
  const destY = unit.y;
  if (state.units.some((u) => u.troops > 0 && u.x === destX && u.y === destY)) return prev;
  unit.x = destX;
  unit.y = destY;
  unit.moved = true;
  state.logs.push(`【出城迎擊】${unit.generalName} 率軍衝出城門，迎戰城外敵軍！`);
  // 第十五輪：出城迎擊也是移動，靠近埋火球要引爆（舊版繞過 moveBattleUnit 沒判定）
  triggerAdjacentFireballs(state);
  return checkBattleFinished(state);
}

// AI 守軍出城迎擊：攻方逼近城牆（3 格內）、守軍兵力不低於攻方七成時，
// 最多兩支部隊衝出城門（每場限一次集體出城，避免每回合反覆進出）。
export function trySallyOut(prev: BattleState): BattleState {
  const state: BattleState = structuredClone(prev);
  if (!state.isSiege || state.sallyUsed || state.finished) return prev;
  if (state.defenderAiPolicy === 'retreat_30') return prev;
  const wallCol = state.gridSize - 4;
  const atkTotal = state.units.filter((u) => u.side === 'attacker' && u.troops > 0).reduce((s, u) => s + u.troops, 0);
  const defTotal = state.units.filter((u) => u.side === 'defender' && u.troops > 0).reduce((s, u) => s + u.troops, 0);
  const attackerNearWall = state.units.some(
    (u) => u.side === 'attacker' && u.troops > 0 && u.x >= wallCol - 4
  );
  // 第八輪放寬出城迎擊：守軍兵力達攻方五成、攻方逼近城牆 4 格內就出城（舊門檻七成太嚴，實測從未觸發）
  if (!attackerNearWall || defTotal < atkTotal * 0.5) return prev;
  const candidates = state.units
    .filter((u) => u.side === 'defender' && u.troops > 0 && !u.moved && !u.acted && u.x >= wallCol)
    .sort((a, b) => b.troops - a.troops)
    .slice(0, 2);
  let moved = 0;
  for (const c of candidates) {
    const next = sallyOutUnit(state, c.id);
    if (next !== state) {
      // sallyOutUnit 回傳新物件才算成功；把它的 units/logs 併回來
      state.units = next.units;
      state.logs = next.logs;
      state.fortifications = next.fortifications;
      state.fireTiles = next.fireTiles;
      state.finished = next.finished;
      state.winner = next.winner;
      moved += 1;
    }
  }
  if (moved > 0) state.sallyUsed = true;
  return state;
}

// ===== 第十輪：全體攻擊（全軍總攻）與部分攻擊（勾選合擊）=====
// Alan 2026-12-14：戰鬥畫面要有全體攻擊，也要有部分攻擊。
// 判定依自己的人物（每位參戰武將的武力／統率／兵力／體力／士氣）與陣容
// （陣型相剋、參戰人數、兵種組成）算攻擊力；敵方防禦依敵將統率／兵力／
// 陣型／地形高低／城牆判定。公式全部寫在預覽與「怎麼玩」裡，數字透明。
//
// 兩者差別（Muse 定的數值，Alan 可再調）：
// - 全體攻擊：全部可參戰武將一起上（至少 2 位），每將耗體力 12、士氣 -5，
// 每方冷卻 3 回合；傷害池係數 0.36，單一敵隊最多損失目前兵力 25%。
// - 部分攻擊：勾選 2 位以上、但不是全部可參戰武將，每將耗體力 8、士氣 -3，
// 每方每回合限 1 次（下回合可再用）；傷害池係數 0.30，單隊上限 20%。
// 未參戰武將本回合還能照常移動／攻擊／放計謀。
// 兩者參戰單位本回合都視為已行動；敵軍會反擊（全體反擊上限 15%、部分 12%），
// 合擊不會一擊打死任何一隊（傷害永遠小於目標目前兵力）。

export type CombinedAttackMode = 'all' | 'partial';

export const COMBINED_ATTACK_RULES: Record<
CombinedAttackMode,
{
name: string;
staminaCost: number;
moraleCost: number;
cooldownRounds: number; // 全體：隔幾回合才能再用；部分：1 = 每回合限 1 次
poolFactor: number;
targetCapRatio: number;
counterFactor: number;
counterCapRatio: number;
gateFactor: number;
}
> = {
all: {
name: '全體攻擊',
staminaCost: 12,
moraleCost: 5,
cooldownRounds: 3,
poolFactor: 0.36,
targetCapRatio: 0.25,
counterFactor: 0.24,
counterCapRatio: 0.15,
gateFactor: 0.4,
},
partial: {
name: '部分攻擊',
staminaCost: 8,
moraleCost: 3,
cooldownRounds: 1,
poolFactor: 0.3,
targetCapRatio: 0.2,
counterFactor: 0.2,
counterCapRatio: 0.12,
gateFactor: 0.3,
},
};

export interface CombinedAttackParticipant {
unitId: string;
generalName: string;
unitName: string;
formationName: string;
troops: number;
wu: number;
tong: number;
stamina: number;
morale: number;
attackPoints: number;
}

export interface CombinedAttackTarget {
unitId: string;
generalName: string;
unitName: string;
formationName: string;
troops: number;
tong: number;
defensePoints: number;
estimatedDamage: number;
estimatedPct: number;
}

export interface CombinedAttackPreview {
mode: CombinedAttackMode;
side: 'attacker' | 'defender';
canUse: boolean;
reasons: string[]; // 不能用的原因（可多個）
cooldownRemaining: number; // 還要等幾回合（0 = 現在可用）
eligibleCount: number; // 本方可參戰武將總數
participants: CombinedAttackParticipant[];
excluded: { generalName: string; reason: string}[];
targets: CombinedAttackTarget[];
attackScore: number;
defenseScore: number;
counterScore: number;
formationMult: number;
formationLabel: string; // 優勢／平手／劣勢（加權平均）
compositionMult: number;
compositionNote: string;
elevationMult: number;
encirclementMult: number;
siegeDefenseMult: number;
estimatedTotalDamage: number;
estimatedCounterDamage: number;
gateDamage: number;
wallDamage: number;
staminaCost: number;
moraleCost: number;
formulaLines: string[];
}

function combinedStaminaFactor(unit: BattleUnit): number {
const pct = unit.maxStamina > 0? unit.stamina / unit.maxStamina: 0;
if (pct >= 0.8) return 1.05;
if (pct >= 0.4) return 0.9;
return 0.7;
}

function combinedMoraleFactor(unit: BattleUnit): number {
if (unit.morale >= 80) return 1.1;
if (unit.morale >= 50) return 1.0;
if (unit.morale >= 30) return 0.9;
return 0.8;
}

/** 每位武將的攻擊點：兵力 × 兵種攻擊 ×（武力＋統率）× 體力 × 士氣 × 陣型 × 水戰。 */
function combinedAttackPoints(state: BattleState, unit: BattleUnit): number {
const def = UNIT_MAP[unit.unitId];
if (!def) return 0;
const stats = getEffectiveStats(unit, state.units);
const terrain = state.terrain[unit.y]?.[unit.x];
let naval = 1;
if (state.isNaval || terrain === 'water') {
naval = def.category === 'navy'? 1.15: terrain === 'water'? 0.85: 1;
}
return (
(unit.troops / 1000) *
def.atk *
((50 + stats.wu * 0.3 + stats.tong * 0.2) / 100) *
combinedStaminaFactor(unit) *
combinedMoraleFactor(unit) *
getFormationAttackMult(unit.formation, def.category, unit.equipment.book === 'sunzi', false) *
naval
);
}

/** 每位敵將的防禦點：用 combat 的共用公式，與進攻選擇視窗同一套算法。 */
function combinedDefensePoints(state: BattleState, unit: BattleUnit): number {
  const stats = getEffectiveStats(unit, state.units);
  return combinedDefensePointsFor({
    troops: unit.troops,
    unitId: unit.unitId,
    tong: stats.tong,
    formation: unit.formation,
    terrain: state.terrain[unit.y]?.[unit.x] ?? 'plain',
    morale: unit.morale,
    hasSunzi: unit.equipment.book === 'sunzi',
    isNavalBattle: Boolean(state.isNaval),
  });
}

function combinedEligibility(
state: BattleState,
side: 'attacker' | 'defender',
staminaCost: number
): { eligible: BattleUnit[]; excluded: { generalName: string; reason: string}[]} {
const eligible: BattleUnit[] = [];
const excluded: { generalName: string; reason: string}[] = [];
for (const u of state.units) {
if (u.side!== side || u.troops <= 0) continue;
const def = UNIT_MAP[u.unitId];
if (def?.noAttack) excluded.push({ generalName: u.generalName, reason: '補給單位不能攻擊'});
else if (u.acted) excluded.push({ generalName: u.generalName, reason: '本回合已行動'});
else if (u.status.confusedTurns > 0) excluded.push({ generalName: u.generalName, reason: '混亂中'});
else if (u.stamina < staminaCost)
excluded.push({ generalName: u.generalName, reason: `體力不足（需 ${staminaCost}，剩 ${u.stamina}）`});
else eligible.push(u);
}
return { eligible, excluded};
}


export interface CombinedAttackAvailability {
  /** 按鈕能不能點開預覽（部分攻擊不含勾選人數，勾選在預覽裡判定） */
  canOpen: boolean;
  reasons: string[];
  /** 按鈕上顯示的短原因（能用時為 null），例如「本回合已用過」「無人可參戰」 */
  shortReason: string | null;
  cooldownRemaining: number;
  eligibleCount: number;
}

/**
 * 合擊按鈕可用狀態（第十一輪小修）：全體／部分攻擊按鈕共用同一份判定，
 * 不能用時按鈕直接停用並寫短原因，不再部分攻擊看起來能點、進預覽才被擋。
 * 預覽 previewCombinedAttack 也讀這份原因，再加上部分攻擊的勾選判定。
 */
export function combinedAttackAvailability(
  state: BattleState,
  side: 'attacker' | 'defender',
  mode: CombinedAttackMode
): CombinedAttackAvailability {
  const rules = COMBINED_ATTACK_RULES[mode];
  const reasons: string[] = [];
  let shortReason: string | null = null;
  const mark = (reason: string, short: string) => {
    reasons.push(reason);
    if (!shortReason) shortReason = short;
  };
  if (state.finished) mark('戰鬥已結束', '戰鬥已結束');
  if (state.duel) mark('單挑進行中，先打完單挑', '單挑中');
  if (state.activeSide !== side) mark('現在不是我方回合', '敵軍回合');

  const lastTurn =
    mode === 'all' ? state.lastAllOutAttackTurn?.[side] : state.lastPartialAttackTurn?.[side];
  const cooldownRemaining =
    lastTurn === undefined ? 0 : Math.max(0, rules.cooldownRounds - (state.turn - lastTurn));
  if (cooldownRemaining > 0) {
    if (mode === 'all') {
      mark(`全體攻擊冷卻中，還要等 ${cooldownRemaining} 回合`, `冷卻 ${cooldownRemaining} 回合`);
    } else {
      mark('部分攻擊本回合已用過，下回合可再用', '本回合已用過');
    }
  }

  const { eligible } = combinedEligibility(state, side, rules.staminaCost);
  const minEligible = mode === 'all' ? 2 : 3;
  if (eligible.length < minEligible) {
    const short = eligible.length === 0 ? '無人可參戰' : '人數不足';
    if (mode === 'all') {
      mark(`全體攻擊需要至少 2 位可參戰武將（現在 ${eligible.length} 位）`, short);
    } else if (eligible.length === 0) {
      mark('無人可參戰（現在 0 位可參戰武將）', short);
    } else {
      mark(
        `部分攻擊需要至少 3 位可參戰武將才能勾一部分（現在 ${eligible.length} 位，請用全體攻擊或普攻）`,
        short
      );
    }
  }

  const targetsRaw = state.units.filter(
    (u) => u.side !== side && u.troops > 0 && !u.status.hidden
  );
  if (targetsRaw.length === 0) {
    mark('沒有看得到的敵軍可以打（伏兵未現身不算）', '無敵軍可打');
  }

  return {
    canOpen: reasons.length === 0,
    reasons,
    shortReason: reasons.length === 0 ? null : shortReason,
    cooldownRemaining,
    eligibleCount: eligible.length,
  };
}

/**
* 合擊預覽（不改狀態）：參戰人物、攻擊力、敵方防禦力、陣剋、預估傷害全算好，
* 玩家看懂判定再按；AI 決策也讀同一份預覽，不另寫一套黑箱公式。
* 部分攻擊要傳 selectedUnitIds（勾選的武將 unit id）。
*/
export function previewCombinedAttack(
state: BattleState,
side: 'attacker' | 'defender',
mode: CombinedAttackMode,
selectedUnitIds?: string[]
): CombinedAttackPreview {
const rules = COMBINED_ATTACK_RULES[mode];
// 按鈕可用狀態與預覽共用同一份原因（冷卻／人數／回合），預覽再加勾選判定
const availability = combinedAttackAvailability(state, side, mode);
const reasons: string[] = [...availability.reasons];
const cooldownRemaining = availability.cooldownRemaining;

const { eligible, excluded} = combinedEligibility(state, side, rules.staminaCost);
let chosen: BattleUnit[] = [];
if (mode === 'all') {
chosen = eligible;
} else {
const picked = new Set(selectedUnitIds?? []);
chosen = eligible.filter((u) => picked.has(u.id));
if (chosen.length < 2) reasons.push(`部分攻擊要勾選至少 2 位武將（現在勾了 ${chosen.length} 位）`);
if (eligible.length >= 2 && chosen.length >= eligible.length)
reasons.push('勾滿全部武將就是全體攻擊，請改按「全體攻擊」或少勾一位');
}

const targetsRaw = state.units.filter(
(u) => u.side!== side && u.troops > 0 &&!u.status.hidden
);

const participants: CombinedAttackParticipant[] = chosen.map((u) => {
const stats = getEffectiveStats(u, state.units);
return {
unitId: u.id,
generalName: u.generalName,
unitName: UNIT_MAP[u.unitId]?.name?? u.unitId,
formationName: FORMATIONS[u.formation].name,
troops: u.troops,
wu: stats.wu,
tong: stats.tong,
stamina: u.stamina,
morale: u.morale,
attackPoints: Math.round(combinedAttackPoints(state, u)),
};
});
const attackScore = participants.reduce((s, p) => s + p.attackPoints, 0);

// 敵方防禦：逐將防禦點加總；守方在城裡（城門未破）再 ×1.15 城防
const siegeDefenseMult =
side === 'attacker' && state.isSiege && state.gateHp > 0? 1.15: 1;
const targetDefense = targetsRaw.map((u) => combinedDefensePoints(state, u));
const defenseScore = Math.round(
targetDefense.reduce((s, v) => s + v, 0) * siegeDefenseMult
);
const counterScore = Math.round(
targetsRaw.reduce((s, u) => s + combinedAttackPoints(state, u), 0)
);

// 陣剋：參戰陣型對敵方陣型逐對加權（權重＝雙方兵力），不是只看主將
let formationMult = 1;
if (chosen.length > 0 && targetsRaw.length > 0) {
let wSum = 0;
let mSum = 0;
for (const a of chosen) {
for (const d of targetsRaw) {
const w = a.troops * d.troops;
wSum += w;
mSum += w * formationMatchup(a.formation, d.formation).atkMult;
}
}
formationMult = wSum > 0? mSum / wSum: 1;
}
const formationLabel =
formationMult > 1.02? '優勢': formationMult < 0.98? '劣勢': '平手';

// 兵種組成：步／騎／弓／水／攻城混編互相掩護，每多一種 +4%，上限 +12%
const categories = new Set(chosen.map((u) => UNIT_MAP[u.unitId]?.category).filter(Boolean));
const compositionMult = 1 + Math.min(0.12, Math.max(0, categories.size - 1) * 0.04);
const compositionNote =
categories.size <= 1
? '單一兵種，無混編加成'
: `${categories.size} 種兵種混編，攻擊 ×${compositionMult.toFixed(2)}`;

// 高低：參戰平均高度 vs 敵軍平均高度，每差 1 級 ±5%，上限 ±10%
const avgElev = (units: BattleUnit[]) =>
units.length === 0
? 1
: units.reduce((s, u) => s + (state.elevation?.[u.y]?.[u.x]?? 1), 0) / units.length;
const elevDiff = avgElev(chosen) - avgElev(targetsRaw);
const elevationMult = 1 + Math.max(-0.1, Math.min(0.1, elevDiff * 0.05));

const encirclementMult =
side === 'attacker' && (state.encirclementMult?? 1) > 1? state.encirclementMult: 1;

const enemyTroops = targetsRaw.reduce((s, u) => s + u.troops, 0);
const participantTroops = chosen.reduce((s, u) => s + u.troops, 0);
const ratio =
attackScore + defenseScore > 0? attackScore / (attackScore + defenseScore): 0.5;
const damagePool = Math.min(
enemyTroops * rules.targetCapRatio,
enemyTroops * rules.poolFactor * ratio * formationMult * compositionMult * elevationMult * encirclementMult
);

const targets: CombinedAttackTarget[] = targetsRaw.map((u, i) => {
const share = enemyTroops > 0? u.troops / enemyTroops: 0;
const cap = Math.floor(u.troops * rules.targetCapRatio);
let est = Math.min(cap, Math.round(damagePool * share));
if (est < 1 && u.troops > 1 && damagePool > 0) est = 1;
if (est >= u.troops) est = u.troops - 1; // 合擊永遠不一擊打死整隊
const stats = getEffectiveStats(u, state.units);
return {
unitId: u.id,
generalName: u.generalName,
unitName: UNIT_MAP[u.unitId]?.name?? u.unitId,
formationName: FORMATIONS[u.formation].name,
troops: u.troops,
tong: stats.tong,
defensePoints: Math.round(targetDefense[i]),
estimatedDamage: Math.max(0, est),
estimatedPct: u.troops > 0? Math.round((Math.max(0, est) / u.troops) * 100): 0,
};
});
const estimatedTotalDamage = targets.reduce((s, t) => s + t.estimatedDamage, 0);

const counterRatio =
counterScore + attackScore > 0? counterScore / (counterScore + attackScore): 0.5;
const counterPool = Math.min(
participantTroops * rules.counterCapRatio,
participantTroops * rules.counterFactor * counterRatio
);
const estimatedCounterDamage = chosen.reduce((s, u) => {
const share = participantTroops > 0? u.troops / participantTroops: 0;
const cap = Math.floor(u.troops * rules.counterCapRatio);
let est = Math.min(cap, Math.round(counterPool * share));
if (est >= u.troops) est = Math.max(0, u.troops - 1);
return s + Math.max(0, est);
}, 0);

const gateDamage =
side === 'attacker' && state.isSiege && state.gateHp > 0
? Math.min(state.gateHp, Math.round(damagePool * rules.gateFactor))
: 0;
const wallDamage =
side === 'attacker' && state.isSiege && state.wallHp > 0
? Math.min(state.wallHp, Math.round(gateDamage * 0.25) + (state.gateHp <= 0? Math.round(damagePool * rules.gateFactor * 0.5): 0))
: 0;

const formulaLines = [
`每將攻擊點＝兵力÷1000 × 兵種攻擊 ×（50＋武力×0.3＋統率×0.2）÷100 × 體力係數 × 士氣係數 × 陣型攻擊`,
`每敵防禦點＝兵力÷1000 × 兵種防禦 ×（50＋統率×0.5）÷100 × 地形防禦 × 陣型防禦${siegeDefenseMult > 1? '，守軍在城裡再 ×1.15 城防': ''}`,
`總傷害池＝敵軍總兵力 × ${rules.poolFactor} × 攻擊÷（攻擊＋防禦）× 陣剋 ×${formationMult.toFixed(2)} × 混編 ×${compositionMult.toFixed(2)} × 高低 ×${elevationMult.toFixed(2)}${encirclementMult > 1? ` × 圍攻 ×${encirclementMult.toFixed(1)}`: ''}，按敵隊兵力比例分攤`,
`單一敵隊最多損失目前兵力 ${Math.round(rules.targetCapRatio * 100)}%，不會一擊打死整隊；敵軍反擊最多打掉參戰隊 ${Math.round(rules.counterCapRatio * 100)}%`,
mode === 'all'
? `限制：全部可參戰武將一起上，每將耗體力 ${rules.staminaCost}、士氣 -${rules.moraleCost}，本回合視為已行動，每方冷卻 ${rules.cooldownRounds} 回合`
: `限制：勾選 2 位以上但不是全部，每將耗體力 ${rules.staminaCost}、士氣 -${rules.moraleCost}，參戰者本回合視為已行動，未參戰者還能行動，每方每回合限 1 次`,
];

return {
mode,
side,
canUse: reasons.length === 0,
reasons,
cooldownRemaining,
eligibleCount: eligible.length,
participants,
excluded,
targets,
attackScore,
defenseScore,
counterScore,
formationMult,
formationLabel,
compositionMult,
compositionNote,
elevationMult,
encirclementMult,
siegeDefenseMult,
estimatedTotalDamage,
estimatedCounterDamage,
gateDamage,
wallDamage,
staminaCost: rules.staminaCost,
moraleCost: rules.moraleCost,
formulaLines,
};
}

/** 全體攻擊預覽（previewCombinedAttack 的 all 模式）。 */
export function previewAllOutAttack(
state: BattleState,
side: 'attacker' | 'defender'
): CombinedAttackPreview {
return previewCombinedAttack(state, side, 'all');
}

/** 部分攻擊預覽：selectedUnitIds 是玩家勾選的武將 unit id。 */
export function previewPartialAttack(
state: BattleState,
side: 'attacker' | 'defender',
selectedUnitIds: string[]
): CombinedAttackPreview {
return previewCombinedAttack(state, side, 'partial', selectedUnitIds);
}

/**
* 施放合擊：逐將貢獻、逐敵傷害、敵軍反擊、城門城牆傷害全部寫進戰報。
* 預覽不能用（冷卻／人數／勾選不合／不是我方回合）就原樣回傳，不偷偷結算。
*/
export function executeCombinedAttack(
prev: BattleState,
side: 'attacker' | 'defender',
mode: CombinedAttackMode,
selectedUnitIds?: string[]
): BattleState {
const preview = previewCombinedAttack(prev, side, mode, selectedUnitIds);
if (!preview.canUse) return prev;
const rules = COMBINED_ATTACK_RULES[mode];
const state: BattleState = structuredClone(prev);
const sideName = side === 'attacker'? '攻方': '守方';
const participantIds = new Set(preview.participants.map((p) => p.unitId));

state.logs.push(
`【${rules.name}】${sideName} ${preview.participants.map((p) => p.generalName).join('、')} 一起出擊！攻擊力 ${preview.attackScore} vs 敵方防禦力 ${preview.defenseScore}，陣剋${preview.formationLabel}（×${preview.formationMult.toFixed(2)}），${preview.compositionNote}。`
);
for (const p of preview.participants) {
state.logs.push(
`【${rules.name}・參戰】${p.generalName}（${p.unitName}・${p.formationName}）武 ${p.wu}／統 ${p.tong}／兵 ${p.troops}，貢獻攻擊點 ${p.attackPoints}。`
);
}

let totalDealt = 0;
for (const t of preview.targets) {
const target = state.units.find((u) => u.id === t.unitId);
if (!target || target.troops <= 0) continue;
const dealt = applyTroopDamage(target, t.estimatedDamage, state.logs);
totalDealt += dealt;
if (dealt > 0) changeMorale(target, -8, state.units);
state.logs.push(
`【${rules.name}・命中】${t.generalName}（${t.unitName}・${t.formationName}）防禦點 ${t.defensePoints}，損失 ${dealt} 兵（剩 ${Math.max(0, target.troops)}），士氣 -8。`
);
}

if (preview.gateDamage > 0 || preview.wallDamage > 0) {
state.gateHp = Math.max(0, state.gateHp - preview.gateDamage);
state.wallHp = Math.max(0, state.wallHp - preview.wallDamage);
state.logs.push(
`【${rules.name}・攻城】城門 -${preview.gateDamage}（剩 ${state.gateHp}），城牆 -${preview.wallDamage}（剩 ${state.wallHp}）。`
);
}

// 敵軍反擊：依敵方攻擊點 vs 我方攻擊力判定，分攤到參戰隊伍
const participantTroops = preview.participants.reduce((s, p) => s + p.troops, 0);
const counterRatio =
preview.counterScore + preview.attackScore > 0
? preview.counterScore / (preview.counterScore + preview.attackScore)
: 0.5;
const counterPool = Math.min(
participantTroops * rules.counterCapRatio,
participantTroops * rules.counterFactor * counterRatio
);
let totalCounter = 0;
for (const p of preview.participants) {
const unit = state.units.find((u) => u.id === p.unitId);
if (!unit || unit.troops <= 0) continue;
const share = participantTroops > 0? p.troops / participantTroops: 0;
const cap = Math.floor(unit.troops * rules.counterCapRatio);
let est = Math.min(cap, Math.round(counterPool * share));
if (est >= unit.troops) est = Math.max(0, unit.troops - 1);
const dealt = applyTroopDamage(unit, Math.max(0, est), state.logs);
totalCounter += dealt;
if (dealt > 0) changeMorale(unit, -3, state.units);
state.logs.push(
`【${rules.name}・反擊】敵軍反擊 ${p.generalName}，損失 ${dealt} 兵（剩 ${Math.max(0, unit.troops)}）。`
);
}

for (const unit of state.units) {
if (!participantIds.has(unit.id)) continue;
unit.stamina = Math.max(0, unit.stamina - rules.staminaCost);
changeMorale(unit, -rules.moraleCost, state.units);
unit.acted = true;
unit.moved = true;
}
if (mode === 'all') {
state.lastAllOutAttackTurn = {...(state.lastAllOutAttackTurn?? {}), [side]: state.turn};
} else {
state.lastPartialAttackTurn = {...(state.lastPartialAttackTurn?? {}), [side]: state.turn};
}
state.logs.push(
`【${rules.name}・結算】共造成 ${totalDealt} 傷，敵軍反擊共 ${totalCounter} 傷；參戰武將耗體力 ${rules.staminaCost}、士氣 -${rules.moraleCost}，本回合已行動${mode === 'partial'? '，未參戰武將還能行動': ''}。`
);
return checkBattleFinished(state);
}

export function executeAllOutAttack(
prev: BattleState,
side: 'attacker' | 'defender'
): BattleState {
return executeCombinedAttack(prev, side, 'all');
}

export function executePartialAttack(
prev: BattleState,
side: 'attacker' | 'defender',
selectedUnitIds: string[]
): BattleState {
return executeCombinedAttack(prev, side, 'partial', selectedUnitIds);
}

export function runAiBattleTurn(prev: BattleState): BattleState {
  let state: BattleState = structuredClone(prev);
  const side = state.activeSide;
  const policy = side === 'defender' ? state.defenderAiPolicy : 'aggressive';

  // Policy: retreat_30 -> if defender total troops < 30% max, retreat to preserve troops
  // 撤退不清零兵力：守軍帶兵離場、攻方奪城，戰報損失以實際傷亡計
  if (side === 'defender' && policy === 'retreat_30') {
    const cur = state.units.filter((u) => u.side === 'defender').reduce((s, u) => s + u.troops, 0);
    const max = state.units.filter((u) => u.side === 'defender').reduce((s, u) => s + u.maxTroops, 0);
    if (max > 0 && cur < max * 0.3) {
      // #6：有部隊中了十面埋伏（noRetreatTurns > 0）就不能執行保全實力撤退
      const pinned = state.units.some(
        (u) => u.side === 'defender' && u.troops > 0 && u.status.noRetreatTurns > 0
      );
      if (pinned) {
        state.logs.push(`【十面埋伏】守軍有人被圍無法撤退，保全實力預案取消！`);
      } else {
        state.logs.push(`【保全實力】守軍兵力低於 30%，依預案主動撤退保兵！`);
        const attackerLosses = state.units
          .filter((u) => u.side === 'attacker')
          .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);
        const defenderLosses = state.units
          .filter((u) => u.side === 'defender')
          .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);
        state.finished = true;
        state.winner = 'attacker';
        const loot = lootForDefeatedGenerals(state.units, 'attacker');
        state.summary = {
          attackerLosses,
          defenderLosses,
          capturedGeneralIds: [],
          goldLooted: 200 + loot.gold,
          lootEquipmentId: loot.equipmentId,
          lootEquipmentName: loot.equipmentName,
          lootFromGeneralName: loot.fromGeneralName,
        };
        state.logs.push(`【戰報】攻方獲勝！奪下 ${state.targetNodeName}。`);
        return state;
      }
    }
  }

  // 第五輪：AI 守軍出城迎擊（攻方逼近城牆、守軍兵力足夠時衝出來，不再只待在城裡）
  if (side === 'defender') {
    const sallied = trySallyOut(state);
    if (sallied !== state) state = sallied;
  }

  // 第十輪：AI 也會合擊——第 2 回合起，攻擊力不輸敵方防禦就全體攻擊；
  // 全體冷卻中且有 4 位以上可參戰時，挑攻擊點最高 2 位打部分攻擊。
  // 判定讀同一份 previewCombinedAttack，防禦判定與玩家完全一致。
  if (state.turn >= 2 && !state.finished) {
    const allPreview = previewCombinedAttack(state, side, 'all');
    if (allPreview.canUse && allPreview.participants.length >= 2 && allPreview.attackScore >= allPreview.defenseScore * 0.95) {
      state.logs.push(`【AI 全體攻擊】${side === 'attacker' ? '攻方' : '守方'}全軍總攻！`);
      state = executeCombinedAttack(state, side, 'all');
      if (state.finished) return state;
      if (!(state.isAutoAttacker && state.isAutoDefender)) return endBattleSideTurn(state);
      return state;
    }
    if (allPreview.eligibleCount >= 4) {
      const top2 = [...allPreview.participants]
        .sort((a, b) => b.attackPoints - a.attackPoints)
        .slice(0, 2)
        .map((p) => p.unitId);
      const partialPreview = previewCombinedAttack(state, side, 'partial', top2);
      if (partialPreview.canUse && partialPreview.attackScore >= partialPreview.defenseScore * 0.55) {
        state.logs.push(`【AI 部分攻擊】${partialPreview.participants.map((p) => p.generalName).join('、')} 合擊！`);
        state = executeCombinedAttack(state, side, 'partial', top2);
        if (state.finished) return state;
        // 部分攻擊後未參戰單位照常行動，不直接結束回合
      }
    }
  }

  const aiUnits = state.units.filter((u) => u.side === side && u.troops > 0 && !u.acted);
  for (const unitRef of aiUnits) {
    if (state.finished) break;
    const unit = state.units.find((u) => u.id === unitRef.id);
    if (!unit || unit.troops <= 0 || unit.acted) continue;

    const enemies = state.units.filter((u) => u.side !== side && u.troops > 0 && !u.status.hidden);
    if (enemies.length === 0) break;

    // #6 挑釁：被挑釁的 AI 單位必須優先攻擊挑釁者（射程內就打，不在射程內就朝挑釁者移動）
    if (unit.status.tauntedById) {
      const taunter = state.units.find(
        (u) => u.id === unit.status.tauntedById && u.troops > 0 && !u.status.hidden
      );
      if (!taunter) {
        // 挑釁者已死就清除（離場／死亡都在 beginSideTurn 另行清除；隱藏時不清，本回合照常行動）
        if (!state.units.some((u) => u.id === unit.status.tauntedById && u.troops > 0)) {
          unit.status.tauntedById = null;
        }
      } else {
        const tRange = getUnitAttackRange(unit, state.terrain[unit.y][unit.x]);
        const tDist = manhattan(unit.x, unit.y, taunter.x, taunter.y);
        if (tDist >= tRange.min && tDist <= tRange.max) {
          state = attackBattleUnit(state, unit.id, taunter.id);
        } else if (!unit.moved) {
          const reachable = Array.from(getReachableTiles(state, unit)).map((k) => {
            const [x, y] = k.split(',').map(Number);
            return { x, y };
          });
          reachable.sort(
            (a, b) =>
              manhattan(a.x, a.y, taunter.x, taunter.y) - manhattan(b.x, b.y, taunter.x, taunter.y)
          );
          if (reachable.length > 0) {
            state = moveBattleUnit(state, unit.id, reachable[0].x, reachable[0].y);
            const movedUnit = state.units.find((u) => u.id === unit.id);
            if (movedUnit && !movedUnit.acted) {
              const mRange = getUnitAttackRange(movedUnit, state.terrain[movedUnit.y][movedUnit.x]);
              const mDist = manhattan(movedUnit.x, movedUnit.y, taunter.x, taunter.y);
              if (mDist >= mRange.min && mDist <= mRange.max) {
                state = attackBattleUnit(state, movedUnit.id, taunter.id);
              }
            }
          }
        }
        continue;
      }
    }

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

    // 第六輪：AI 也會看陣剋陣——我方陣被對方陣剋時，先變陣再打（變陣不佔攻擊行動，
    // 每回合限一次；八卦陣要智力 ≥85）。變完陣照常移動、攻擊，不會因為變陣就不能打。
    {
      const nearestEnemy = pickWeakestEnemy(enemies, unit.x, unit.y) ?? enemies[0];
      const matchup = formationMatchup(unit.formation, nearestEnemy.formation);
      if (matchup.relation === 'disadvantage' && !unit.formationChanged) {
        const counters = counterFormationsAgainst(nearestEnemy.formation).filter(
          (f) => f !== unit.formation && (f !== 'bagua' || getEffectiveStats(unit, state.units).zhi >= 85)
        );
        if (counters.length > 0) {
          const before = state.units.find((u) => u.id === unit.id)?.formation;
          state = switchUnitFormation(state, unit.id, counters[0]);
          const after = state.units.find((u) => u.id === unit.id)?.formation;
          if (before !== after) {
            state.logs.push(`【AI 變陣】${unit.generalName} 見陣勢被剋，改用${FORMATIONS[counters[0]].name}反剋！`);
          }
        }
      }
    }

    // 2. Move according to policy
    // 第四輪 AI 強化：主目標改挑最弱的敵軍（兵最少，其次士氣最低、最近），
    // 不再只打最近／陣列第一個；移動時仍朝該目標的射程走。
    const nearest = pickWeakestEnemy(enemies, unit.x, unit.y) ?? enemies[0];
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

    // 第十四輪 AI：戰法/工事/急行軍
    {
      const u2 = state.units.find((u) => u.id === unit.id);
      if (u2 && !u2.acted && u2.troops > 0) {
        const tac = tacticForUnit(u2);
        const tacTarget = state.units.filter((e) => e.side !== side && e.troops > 0 && !e.status.hidden && manhattan(e.x, e.y, u2.x, u2.y) >= 1 && manhattan(e.x, e.y, u2.x, u2.y) <= tac.range)
          .sort((a, b) => a.troops - b.troops)[0];
        if (tacTarget && tac.id !== 'supply_aid' && (u2.tacticCooldownTurns || 0) <= 0 && Math.random() < 0.55) {
          state = executeTactic(state, u2.id, tacTarget.id);
          state.logs.push(`【AI 戰法】${u2.generalName} 施放【${tac.name}】！`);
          continue;
        }
        if (!tacTarget && state.turn >= 2 && Math.random() < 0.18) {
          const spots = [[u2.x+1,u2.y],[u2.x-1,u2.y],[u2.x,u2.y+1],[u2.x,u2.y-1]].filter(([x,y]) => x>=0&&y>=0&&x<state.gridSize&&y<state.gridSize&&state.terrain[y][x]!=='wall'&&!state.units.some((e)=>e.troops>0&&e.x===x&&e.y===y));
          if (spots[0]) { const before = (state.fortifications||[]).length; state = buildFortification(state, u2.id, 'arrowTower', spots[0][0], spots[0][1]); if ((state.fortifications||[]).length > before) { state.logs.push(`【AI 工事】${u2.generalName} 建箭樓！`); continue; } }
        }
      }
    }
    // 3. Attack or cast stratagem if in range
    const refreshed = state.units.find((u) => u.id === unit.id);
    if (!refreshed || refreshed.troops <= 0 || refreshed.acted) continue;
    // 第四輪：射程內的攻擊目標也挑最弱者，不是陣列第一個
    const inRangeEnemies = state.units.filter(
      (e) =>
        e.side !== side &&
        e.troops > 0 &&
        !e.status.hidden &&
        manhattan(refreshed.x, refreshed.y, e.x, e.y) >= range.min &&
        manhattan(refreshed.x, refreshed.y, e.x, e.y) <= range.max
    );
    const targetInRange = pickWeakestEnemy(inRangeEnemies, refreshed.x, refreshed.y);

    // #76：AI 計謀擴大——不再只會火／混亂／水攻，改用該武將已學會的計謀（符合射程與冷卻、45% 機率），
    // 目標挑射程內兵力最少者（同兵力挑最近）；智力不另設門檻，成功率由 calculateStratagemChance 用
    // getEffectiveStats 的有效智力計算（舊程式用基礎智力且門檻 80，已刪除）
    const usable: { sid: string; target: BattleUnit }[] = [];
    for (const sid of refreshed.equippedStratagems) {
      const sDef = STRATAGEM_MAP[sid];
      if (!sDef || sDef.scope !== 'battle' || sDef.range <= 0) continue;
      if (SELF_STRATAGEM_IDS.has(sid)) continue;
      if ((refreshed.cooldowns[sid] || 0) > 0) continue;
      if (refreshed.stamina < sDef.staminaCost) continue;
      const inRange = state.units
        .filter(
          (e) =>
            e.side !== side &&
            e.troops > 0 &&
            !e.status.hidden &&
            manhattan(refreshed.x, refreshed.y, e.x, e.y) <= sDef.range
        )
        .sort(
          (a, b) =>
            a.troops - b.troops ||
            manhattan(refreshed.x, refreshed.y, a.x, a.y) -
              manhattan(refreshed.x, refreshed.y, b.x, b.y)
        );
      if (inRange.length === 0) continue;
      usable.push({ sid, target: inRange[0] });
    }
    // 第四輪：計謀目標已在上面按「兵最少」排過，usable 也按目標兵力排，
    // 優先打最弱的那一個，不再隨機挑計謀／目標
    usable.sort((a, b) => a.target.troops - b.target.troops);
    if (usable.length > 0 && Math.random() < 0.45) {
      const pick = usable[0];
      state = castBattleStratagem(state, refreshed.id, pick.sid, pick.target.id);
      continue;
    }

    if (targetInRange) {
      state = attackBattleUnit(state, refreshed.id, targetInRange.id);
    } else if (side === 'attacker' && state.isSiege && (state.gateHp > 0 || state.wallHp > 0) && Math.abs((state.gridSize - 4) - refreshed.x) <= range.max) {
      state = attackGateOrWall(state, refreshed.id);
    } else if (!refreshed.acted) {
      const d = manhattan(refreshed.x, refreshed.y, nearest.x, nearest.y);
      state.logs.push(`【AI 待命】${refreshed.generalName} 本回合沒有攻擊：最近敵軍 ${nearest.generalName} 距離 ${d} 格，射程 ${range.min}-${range.max} 格${policy === 'hold' ? '，守城策略優先待在防禦位置' : d > range.max ? '，已朝敵軍移動但還沒進入射程' : '，位置或行動受限'}。`);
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
  state.logs.push(`【自動結算】從第 ${state.turn} 回合開始由電腦接手雙方打完；回合數會往前跳，武將體力下降會疲勞，武／統／智有效值可能下降（體力<80% ×0.85、<40% ×0.65），不是能力被永久刪掉。`);
  let guard = 0;
  while (!state.finished && guard < 40) {
    state = runAiBattleTurn(state);
    if (state.finished) break;
    // 換邊＋回合開始結算（與手動回合同一套 beginSideTurn：灼燒／混亂／冷卻／東風／潰逃都會跑）
    state = beginSideTurn(state);
    state = checkBattleFinished(state);
    guard += 1;
  }
  if (!state.finished) {
    const atkTotal = state.units.filter((u) => u.side === 'attacker').reduce((s, u) => s + u.troops, 0);
    const defTotal = state.units.filter((u) => u.side === 'defender').reduce((s, u) => s + u.troops, 0);
    // 強制結算：戰報損失以實際傷亡計（不是剩餘兵力的 25%）
    const attackerLosses = state.units
      .filter((u) => u.side === 'attacker')
      .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);
    const defenderLosses = state.units
      .filter((u) => u.side === 'defender')
      .reduce((s, u) => s + (u.maxTroops - Math.max(0, u.troops)), 0);
    state.finished = true;
    state.winner = atkTotal >= defTotal ? 'attacker' : 'defender';
    const loot = lootForDefeatedGenerals(state.units, state.winner);
    state.summary = {
      attackerLosses,
      defenderLosses,
      capturedGeneralIds: [],
      goldLooted: (state.winner === 'attacker' ? 200 : 100) + loot.gold,
      lootEquipmentId: loot.equipmentId,
      lootEquipmentName: loot.equipmentName,
      lootFromGeneralName: loot.fromGeneralName,
    };
    state.logs.push(`【戰報】40 步未分勝負，依剩餘兵力判${state.winner === 'attacker' ? '攻方' : '守方'}獲勝。`);
  }
  state.logs.push(`【自動結算完成】打到第 ${state.turn} 回合結束；參戰武將體力與負傷會帶回大地圖，休息可恢復有效能力。`);
  return state;
}

// ===== 第十四輪：兵種戰法/急行軍/工事/火船/兵裝/傷害預測 =====
export function previewDamage(state: BattleState, attackerId: string, targetId: string) {
  const atk = state.units.find((u) => u.id === attackerId);
  const def = state.units.find((u) => u.id === targetId);
  if (!atk || !def) return null;
  const { damage } = calculatePhysicalDamage(state, atk, def, atk.movedTiles || 0);
  const counterRange = getUnitAttackRange(def, state.terrain[def.y][def.x]);
  const dist = manhattan(atk.x, atk.y, def.x, def.y);
  const counter = def.troops > damage && dist >= counterRange.min && dist <= counterRange.max
    ? Math.round(calculatePhysicalDamage(state, def, atk, 0).damage * 0.65) : 0;
  return { damage, counter, targetRemaining: Math.max(0, def.troops - damage), willKill: damage >= def.troops };
}
export function tacticForUnit(unit: BattleUnit) {
  const cat = UNIT_MAP[unit.unitId]?.category || 'infantry';
  return TACTICS[cat];
}
export function previewTactic(state: BattleState, unitId: string, targetId?: string) {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) return null;
  const tactic = tacticForUnit(unit);
  const target = targetId ? state.units.find((u) => u.id === targetId) : undefined;
  const est = target && tactic.mult > 0 ? Math.round(calculatePhysicalDamage(state, unit, target, unit.movedTiles || 0).damage * tactic.mult) : 0;
  return { tactic, estimatedDamage: est, canUse: !unit.acted && unit.side === state.activeSide && (unit.tacticCooldownTurns || 0) <= 0 && unit.stamina >= tactic.staminaCost };
}
export function executeTactic(prev: BattleState, unitId: string, targetId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId);
  const target = state.units.find((u) => u.id === targetId);
  if (!unit || !target || unit.acted || unit.troops <= 0 || target.troops <= 0 || unit.side !== state.activeSide) return prev;
  const tactic = tacticForUnit(unit);
  if ((unit.tacticCooldownTurns || 0) > 0 || unit.stamina < tactic.staminaCost) return prev;
  const dist = manhattan(unit.x, unit.y, target.x, target.y);
  if (dist < 1 || dist > tactic.range) return prev;
  const isSupply = tactic.id === 'supply_aid';
  if (isSupply ? target.side !== unit.side : target.side === unit.side) return prev;
  unit.stamina -= tactic.staminaCost;
  unit.tacticCooldownTurns = tactic.cooldown;
  unit.acted = true;
  state.tpEarned = state.tpEarned || {};
  if (isSupply) {
    const heal = Math.min(target.maxTroops - target.troops, Math.round(target.maxTroops * 0.05));
    target.troops += heal; target.stamina = Math.min(target.maxStamina, target.stamina + 15); changeMorale(target, 10, state.units);
    state.logs.push(`【戰法・糧草接濟】${unit.generalName} 接濟 ${target.generalName}：回兵 ${heal}、氣力 +15、士氣 +10。`);
    return checkBattleFinished(state);
  }
  const base = calculatePhysicalDamage(state, unit, target, unit.movedTiles || 0).damage;
  const dealt = applyTroopDamage(target, Math.round(base * tactic.mult), state.logs);
  state.tpEarned[unit.side] = (state.tpEarned[unit.side] || 0) + Math.floor(dealt / 100) + 10;
  state.logs.push(`【戰法・${tactic.name}】${unit.generalName} 對 ${target.generalName} 造成 ${dealt} 傷（耗氣力 ${tactic.staminaCost}，冷卻 ${tactic.cooldown} 回合）。`);
  if (tactic.id === 'pierce') {
    const dx = Math.sign(target.x - unit.x), dy = Math.sign(target.y - unit.y);
    const behind = state.units.find((u) => u.side !== unit.side && u.troops > 0 && u.x === target.x + dx && u.y === target.y + dy);
    if (behind) { const d2 = applyTroopDamage(behind, Math.round(dealt * 0.6), state.logs); state.logs.push(`【突破穿刺】穿透波及 ${behind.generalName}，造成 ${d2} 傷！`); }
  } else if (tactic.id === 'charge_knock' && target.troops > 0) {
    const dx = Math.sign(target.x - unit.x), dy = Math.sign(target.y - unit.y);
    const nx = target.x + dx, ny = target.y + dy;
    const blocked = nx < 0 || ny < 0 || nx >= state.gridSize || ny >= state.gridSize || state.terrain[ny][nx] === 'wall' || state.units.some((u) => u.troops > 0 && u.x === nx && u.y === ny);
    if (blocked) { const d2 = applyTroopDamage(target, Math.round(dealt * 0.4), state.logs); target.status.confusedTurns = Math.max(target.status.confusedTurns, 1); state.logs.push(`【突出擊退】${target.generalName} 被撞上障礙，衝撞傷 ${d2} 並混亂！`); }
    else { target.x = nx; target.y = ny; state.logs.push(`【突出擊退】${target.generalName} 被擊退 1 格！`); }
  } else if (tactic.id === 'volley' || tactic.id === 'catapult_shot') {
    for (const other of state.units.filter((u) => u.id !== target.id && u.side !== unit.side && u.troops > 0 && manhattan(u.x, u.y, target.x, target.y) === 1)) {
      const d2 = applyTroopDamage(other, Math.round(dealt * 0.5), state.logs);
      state.logs.push(`【${tactic.name}】範圍波及 ${other.generalName}，造成 ${d2} 傷！`);
    }
    if (tactic.id === 'catapult_shot' && state.isSiege && unit.side === 'attacker') {
      const gd = Math.round(dealt * 0.3); state.gateHp = Math.max(0, state.gateHp - gd); state.wallHp = Math.max(0, state.wallHp - Math.round(gd / 2));
      state.logs.push(`【投石轟擊】城門 -${gd}、城牆 -${Math.round(gd / 2)}！`);
    }
  } else if (tactic.id === 'bear_hook' && target.troops > 0) {
    changeMorale(target, -10, state.units);
    const dx = Math.sign(unit.x - target.x), dy = Math.sign(unit.y - target.y);
    const nx = target.x + (Math.abs(unit.x - target.x) >= Math.abs(unit.y - target.y) ? dx : 0);
    const ny = target.y + (Math.abs(unit.x - target.x) >= Math.abs(unit.y - target.y) ? 0 : dy);
    if (!state.units.some((u) => u.troops > 0 && u.x === nx && u.y === ny) && state.terrain[ny]?.[nx] !== 'wall') { target.x = nx; target.y = ny; }
    state.logs.push(`【熊手拉人】${target.generalName} 被熊手拉近，士氣 -10！`);
  }
  triggerAdjacentFireballs(state); // 被擊退/熊手拉近埋火球也引爆
  if (target.troops <= 0) { unit.status.aweTurns = Math.max(unit.status.aweTurns || 0, 2); state.logs.push(`【威風】${unit.generalName} 以戰法擊破敵軍，威風凜凜！`); }
  else if (dealt >= target.maxTroops * 0.25) { target.status.woundedTurns = Math.max(target.status.woundedTurns || 0, 2); state.logs.push(`【負傷】${target.generalName} 被戰法重創負傷！`); }
  return checkBattleFinished(state);
}
export function forcedMarch(prev: BattleState, unitId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || unit.acted || unit.troops <= 0 || unit.side !== state.activeSide || unit.forcedMarchUsed || unit.stamina < 10) return prev;
  unit.stamina -= 10; unit.extraMoveTiles = 3; unit.forcedMarchUsed = true; unit.moved = false;
  state.logs.push(`【強行急行軍】${unit.generalName} 強行急行軍，移動 +3 格、氣力 -10！`);
  return state;
}
export function switchUnitType(prev: BattleState, unitId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || !unit.altUnitId || unit.acted || unit.side !== state.activeSide || unit.unitSwitchedTurn === state.turn || unit.stamina < 5) return prev;
  const old = unit.unitId; unit.unitId = unit.altUnitId; unit.altUnitId = old; unit.unitSwitchedTurn = state.turn; unit.stamina -= 5;
  state.logs.push(`【兵裝切換】${unit.generalName} 切換兵裝為 ${UNIT_MAP[unit.unitId]?.name}（耗氣力 5，本回合限 1 次）。`);
  return state;
}
/**
 * 第十七輪：工事放置失敗原因（null = 可以建）。舊版失敗只回傳原狀態，
 * 畫面給一句通用提示，玩家分不清是腳下不行、有人站還是距離太遠。
 * 規則：陣／土壘可建腳下或相鄰空格；箭樓／投石台／鼓樂台／埋火球
 * 只能建相鄰空格（不能建腳下或有人站的格子，斜角不算相鄰）。
 */
export function fortificationBuildError(prev: BattleState, unitId: string, kind: FortificationKind, x: number, y: number): string | null {
  const unit = prev.units.find((u) => u.id === unitId);
  const def = FORT_MAP[kind];
  if (!unit || !def) return '找不到要建工事的部隊。';
  if (unit.troops <= 0) return `${unit.generalName} 已被擊破，不能建工事。`;
  if (unit.side !== prev.activeSide) return `現在是${prev.activeSide === 'attacker' ? '攻方' : '守方'}回合，${unit.generalName} 不能建工事。`;
  if (unit.acted) return `${unit.generalName} 本回合行動已用完，不能再建工事，請按「結束本回合」。`;
  if (unit.stamina < def.staminaCost) return `氣力不足：建【${def.name}】要 ${def.staminaCost} 氣力，${unit.generalName} 只剩 ${unit.stamina}。`;
  if (x < 0 || y < 0 || x >= prev.gridSize || y >= prev.gridSize) return '那格在戰場外面，不能建工事。';
  const dist = manhattan(unit.x, unit.y, x, y);
  const canStandOn = kind === 'camp' || kind === 'earthwork' || kind === 'trench';
  if (dist > 1) return `距離太遠：【${def.name}】${canStandOn ? '只能建在自己腳下或相鄰空格' : '只能建在相鄰空格'}（斜角不算相鄰），你點的格子距離 ${dist} 格。`;
  if (prev.terrain[y][x] === 'wall') return '那格是城牆，不能建工事，請點城牆外的空格。';
  const existing = (prev.fortifications || []).find((f) => f.hp > 0 && f.x === x && f.y === y);
  if (existing) return `那格已經有【${FORT_MAP[existing.kind].name}】，不能重疊建工事。`;
  const occupant = prev.units.find((u) => u.troops > 0 && u.x === x && u.y === y);
  if (occupant && !canStandOn) {
    return occupant.id === unit.id
      ? `【${def.name}】不能建在自己腳下，只能建在相鄰空格；只有陣／土壘／壕溝可建腳下。`
      : `那格站著${occupant.generalName}，【${def.name}】只能建在相鄰空格；只有陣／土壘／壕溝可建在有人站的格子。`;
  }
  return null;
}

export function buildFortification(prev: BattleState, unitId: string, kind: FortificationKind, x: number, y: number): BattleState {
  if (fortificationBuildError(prev, unitId, kind, x, y)) return prev;
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId)!;
  const def = FORT_MAP[kind];
  const fortTech = state.techLevels?.[unit.side]?.fortify || 0;
  const hp = Math.round(def.hp * (1 + 0.25 * fortTech));
  state.fortifications = [...(state.fortifications || []), { id: `fort_${Date.now()}_${x}_${y}`, kind, side: unit.side, x, y, hp, maxHp: hp, builtBy: unit.generalName }];
  unit.stamina -= def.staminaCost; unit.acted = true;
  state.logs.push(`【建造工事】${unit.generalName} 建成【${def.name}】（耐久 ${hp}，${def.desc}）。`);
  return state;
}
export function repairFortification(prev: BattleState, unitId: string, fortId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId);
  const fort = (state.fortifications || []).find((f) => f.id === fortId);
  if (!unit || !fort || fort.hp <= 0 || fort.side !== unit.side || unit.acted || unit.side !== state.activeSide || unit.stamina < 8 || manhattan(unit.x, unit.y, fort.x, fort.y) > 1) return prev;
  const heal = Math.min(fort.maxHp - fort.hp, Math.round(fort.maxHp * 0.4));
  fort.hp += heal; unit.stamina -= 8; unit.acted = true;
  state.logs.push(`【修繕工事】${unit.generalName} 修繕【${FORT_MAP[fort.kind].name}】，耐久 +${heal}（${fort.hp}/${fort.maxHp}）。`);
  return state;
}
export function deployFireShip(prev: BattleState, unitId: string, x: number, y: number): BattleState {
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || !state.isNaval || unit.acted || unit.side !== state.activeSide || unit.stamina < 10) return prev;
  if (manhattan(unit.x, unit.y, x, y) !== 1 || state.terrain[y]?.[x] !== 'water') return prev;
  if (state.units.some((u) => u.troops > 0 && u.x === x && u.y === y)) return prev;
  state.fireShips = [...(state.fireShips || []), { id: `fireship_${Date.now()}`, x, y, side: unit.side, turns: 2 }];
  unit.stamina -= 10; unit.acted = true;
  state.logs.push(`【火船投放】${unit.generalName} 投放火船（2 回合內可引爆，敵船靠近回合結束自動引爆）。`);
  return state;
}
export function detonateFireShip(prev: BattleState, shipId: string): BattleState {
  const state: BattleState = structuredClone(prev);
  const ship = (state.fireShips || []).find((f) => f.id === shipId);
  if (!ship || ship.side !== state.activeSide) return prev;
  explodeFireShip(state, ship);
  state.fireShips = (state.fireShips || []).filter((f) => f.id !== shipId);
  return checkBattleFinished(state);
}
function explodeFireShip(state: BattleState, ship: { x: number; y: number; side: 'attacker' | 'defender' }) {
  for (const u of state.units.filter((e) => e.side !== ship.side && e.troops > 0 && manhattan(e.x, e.y, ship.x, ship.y) <= 1)) {
    const dealt = applyTroopDamage(u, Math.round(u.troops * 0.15) + 400, state.logs);
    u.status.burnTurns = Math.max(u.status.burnTurns, 2); changeMorale(u, -15, state.units);
    state.logs.push(`【火船引爆】火船爆炸波及 ${u.generalName}，損失 ${dealt} 兵並灼燒！`);
  }
  state.fireTiles = [...(state.fireTiles || []), { x: ship.x, y: ship.y, turns: 2, side: ship.side }];
  state.logs.push(`【火船引爆】水面燃起火焰地形！`);
}
function round14EndOfSide(state: BattleState, side: 'attacker' | 'defender') {
  // 第十五輪：回合結束時敵軍仍在埋火球相鄰格也要引爆（不分哪一方回合結束）
  triggerAdjacentFireballs(state);
  const fortTech = state.techLevels?.[side]?.fortify || 0;
  for (const fort of state.fortifications || []) {
    if (fort.hp <= 0 || fort.side !== side) continue;
    const def = FORT_MAP[fort.kind];
    if (fort.kind === 'drum') {
      for (const u of state.units.filter((e) => e.side === side && e.troops > 0 && manhattan(e.x, e.y, fort.x, fort.y) <= 2)) {
        changeMorale(u, 5, state.units); u.stamina = Math.min(u.maxStamina, u.stamina + 5);
      }
      state.logs.push(`【鼓樂台】鼓聲振奮，周圍友軍士氣 +5、氣力 +5。`);
    } else if (fort.kind === 'arrowTower' || fort.kind === 'catapult') {
      const targets = state.units.filter((e) => e.side !== side && e.troops > 0 && !e.status.hidden && manhattan(e.x, e.y, fort.x, fort.y) <= def.range)
        .sort((a, b) => manhattan(a.x, a.y, fort.x, fort.y) - manhattan(b.x, b.y, fort.x, fort.y));
      if (targets[0]) {
        const dmg = Math.round((fort.kind === 'arrowTower' ? 500 : 700) * (1 + 0.25 * fortTech));
        const before = targets[0].troops;
        const dealt = applyTroopDamage(targets[0], dmg, state.logs);
        state.logs.push(`【${side === 'attacker' ? '攻方' : '守方'}${def.name}齊射】回合結束自動攻擊敵軍 ${targets[0].generalName}，造成 ${dealt} 傷（兵力 ${before}→${targets[0].troops}）；工事只打敵軍，不打同陣營。`);
        if (fort.kind === 'catapult') for (const o of targets.filter((e) => e.id !== targets[0].id && manhattan(e.x, e.y, targets[0].x, targets[0].y) === 1)) {
          const ob = o.troops;
          const d2 = applyTroopDamage(o, Math.round(dmg * 0.5), state.logs);
          state.logs.push(`【${side === 'attacker' ? '攻方' : '守方'}投石台】範圍波及敵軍 ${o.generalName}，造成 ${d2} 傷（兵力 ${ob}→${o.troops}）。`);
        }
      }
    } else if (fort.kind === 'ladder' && state.isSiege && side === 'attacker') {
      // 第十九輪雲梯攀城
      const wallDmg = Math.min(state.wallHp, Math.round(2500 * (1 + 0.25 * fortTech)));
      const gateDmg = Math.min(state.gateHp, Math.round(1000 * (1 + 0.25 * fortTech)));
      state.wallHp -= wallDmg; state.gateHp -= gateDmg;
      state.logs.push(`【雲梯】士兵攀雲梯上城，城牆 -${wallDmg}（剩 ${state.wallHp}/${state.maxWallHp}）、城門 -${gateDmg}（剩 ${state.gateHp}/${state.maxGateHp}）！`);
    } else if (fort.kind === 'tunnel' && state.isSiege && side === 'attacker') {
      // 第十九輪地道挖門
      const gateDmg = Math.min(state.gateHp, Math.round(3000 * (1 + 0.25 * fortTech)));
      state.gateHp -= gateDmg;
      state.logs.push(`【地道】地道挖到城門下，城門 -${gateDmg}（剩 ${state.gateHp}/${state.maxGateHp}）！`);
      if (state.gateHp === 0) state.logs.push(`【破門】地道挖穿城門，攻方可直入城內！`);
    } else if (fort.kind === 'fireCamp') {
      // 第十九輪火燒營：點燃相鄰敵軍（雨天失效）
      if (state.weather === 'rain') {
        state.logs.push(`【火燒營】雨天點不著火，火燒營失效。`);
      } else {
        const fireMult = battleConditionMods(state.weather, state.night).fireMult;
        for (const e of state.units.filter((u) => u.side !== side && u.troops > 0 && manhattan(u.x, u.y, fort.x, fort.y) <= 1)) {
          const before = e.troops;
          const dealt = applyTroopDamage(e, Math.round((e.troops * 0.08 + 300) * fireMult), state.logs);
          e.status.burnTurns = Math.max(e.status.burnTurns, 2);
          state.logs.push(`【火燒營】火焰吞沒 ${e.generalName} 營地，損失 ${dealt} 兵（兵力 ${before}→${e.troops}）並灼燒！`);
        }
        state.fireTiles = [...(state.fireTiles || []), { x: fort.x, y: fort.y, turns: 2, side }];
      }
    }
  }
  // 火船：敵靠近自動引爆，否則倒數
  const remainShips: typeof state.fireShips = [];
  for (const ship of state.fireShips || []) {
    if (ship.side !== side) { remainShips.push(ship); continue; }
    const near = state.units.some((e) => e.side !== side && e.troops > 0 && manhattan(e.x, e.y, ship.x, ship.y) <= 1);
    ship.turns -= 1;
    if (near || ship.turns <= 0) explodeFireShip(state, ship); else remainShips.push(ship);
  }
  state.fireShips = remainShips;
  // 火焰地形回合結束燒站在上面的人並倒數
  const remainFire: typeof state.fireTiles = [];
  for (const f of state.fireTiles || []) {
    const u = state.units.find((e) => e.troops > 0 && e.x === f.x && e.y === f.y);
    if (u) { const dealt = applyTroopDamage(u, Math.round(u.troops * 0.05) + 100, state.logs); state.logs.push(`【火焰地形】${u.generalName} 在火場中損失 ${dealt} 兵！`); }
    f.turns -= 1; if (f.turns > 0) remainFire.push(f);
  }
  state.fireTiles = remainFire;
}


// ===== 第十六輪：消耗道具與休息 =====
export function useBattleItem(prev: BattleState, unitId: string, itemId: string): BattleState {
  const def = BATTLE_ITEM_MAP[itemId];
  const unit0 = prev.units.find((u) => u.id === unitId);
  if (!def || !unit0 || prev.finished || prev.duel) return prev;
  if (unit0.acted || unit0.troops <= 0 || unit0.side !== prev.activeSide) return prev;
  const bag = prev.items?.[unit0.side] || {};
  if ((bag[itemId] || 0) <= 0) return prev;
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId)!;
  state.items = { ...(state.items || {}), [unit.side]: { ...(state.items?.[unit.side] || {}), [itemId]: Math.max(0, (state.items?.[unit.side]?.[itemId] || 0) - 1) } };
  if (itemId === 'herb') {
    const heal = Math.min(unit.maxTroops - unit.troops, Math.round(unit.maxTroops * 0.15));
    unit.troops += heal;
    state.logs.push(`【道具】${unit.generalName} 使用回春草，恢復 ${heal} 兵（兵力 ${unit.troops}/${unit.maxTroops}）。`);
  } else if (itemId === 'wine') {
    unit.stamina = Math.min(unit.maxStamina, unit.stamina + 30);
    changeMorale(unit, 10, state.units);
    state.logs.push(`【道具】${unit.generalName} 飲壯行酒，體力 +30（${unit.stamina}/${unit.maxStamina}）、士氣 +10（${unit.morale}）。`);
  } else if (itemId === 'clear') {
    unit.status.confusedTurns = 0;
    unit.status.burnTurns = 0;
    state.logs.push(`【道具】${unit.generalName} 服清心丹，解除混亂與灼燒。`);
  }
  unit.acted = true;
  return state;
}

/** 休息：本回合不攻擊，體力 +15、士氣 +5，行動結束。 */
export function restBattleUnit(prev: BattleState, unitId: string): BattleState {
  const unit0 = prev.units.find((u) => u.id === unitId);
  if (!unit0 || prev.finished || prev.duel || unit0.acted || unit0.troops <= 0 || unit0.side !== prev.activeSide) return prev;
  const state: BattleState = structuredClone(prev);
  const unit = state.units.find((u) => u.id === unitId)!;
  unit.stamina = Math.min(unit.maxStamina, unit.stamina + 15);
  changeMorale(unit, 5, state.units);
  unit.acted = true;
  state.logs.push(`【休息】${unit.generalName} 原地休息，體力 +15（${unit.stamina}/${unit.maxStamina}）、士氣 +5（${unit.morale}）。`);
  return state;
}
