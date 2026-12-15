// 第十輪進攻選擇流程（Alan 2026-12-14）：
// 按「我要進攻」後先選大將與部隊——每位大將自己選兵種、自己選派多少兵，
// 選完按「進攻○○」才進戰鬥，戰場單位與選擇一一對應，不自動平分、不換兵種。
// 這支檔案是純驗證＋預估邏輯，畫面（AttackSetupModal）與 App 出兵都讀同一份。
import { getCommandCap } from '../data/generals';
import { FORMATIONS, TERRAIN_INFO, UNIT_MAP } from '../data/units';
import { combinedDefensePointsFor, getEffectiveStats } from '../engine/combat';
import { generateBattleTerrain } from './battleTerrain';
import type { BattleUnit, FormationId, General, MapNode } from '../types/game';

export interface AttackAssignment {
  generalId: string;
  unitId: string;
  troops: number;
}

export interface AttackSetupValidation {
  ok: boolean;
  errors: string[];
  totalTroops: number;
  /** 每種兵種合計派多少（檢查城內守軍／總兵池上限用） */
  troopsByUnit: Record<string, number>;
  attackScore: number;
  defenseScore: number;
  /** 防禦力明細：與進戰鬥後全體攻擊預覽同一公式，數字對得起來 */
  defenseBreakdown: CityDefenseBreakdown;
  targetGarrisonTroops: number;
  estimateLabel: string;
}

export interface CityDefenderMember {
  general: General;
  unitId: string;
  troops: number;
  formation: FormationId;
}

export interface CityDefenseBreakdown {
  /** 與戰鬥預覽相同的防禦力（守軍防禦點合計 × 城防倍率，四捨五入） */
  defenseScore: number;
  /** 城防倍率前的守軍防禦點合計（未四捨五入的總和取整顯示） */
  baseDefensePoints: number;
  /** 城門未破的城防倍率（攻城 1.15，否則 1） */
  siegeMult: number;
  defenders: {
    generalName: string;
    unitName: string;
    troops: number;
    tong: number;
    formationName: string;
    terrainName: string;
    defensePoints: number;
  }[];
  /** 給玩家看的明細行：逐隊防禦點、城防加成、與戰鬥預覽關係 */
  noteLines: string[];
}

export const MAX_ATTACK_GENERALS = 5;
export const MIN_ASSIGNMENT_TROOPS = 1000;

/** 這位武將能不能從出發城出征；不能就回原因（行軍中／不在此城／被俘）。 */
export function attackGeneralBlockReason(
  general: General,
  origin: MapNode,
  nodes: MapNode[]
): string | null {
  if (general.capturedBy) return '被俘中，不能出征';
  if (general.transfer) return '行軍中，不能同時出征';
  if (general.cityId !== origin.id) {
    const where = nodes.find((n) => n.id === general.cityId)?.name;
    return where ? `現在在${where}，不在${origin.name}` : `不在${origin.name}`;
  }
  return null;
}


/** 無駐將時的守城民兵隊（與 App 開戰時同一組數值，統率 45）。 */
function makeCityMilitiaGeneral(): General {
  return {
    id: 'militia_defender',
    name: '守城民兵隊',
    faction: 'qun',
    primaryStat: 'tong',
    level: 1,
    exp: 0,
    rank: 0,
    stats: { wu: 45, tong: 45, zhi: 35, zheng: 30, mei: 30 },
    stamina: 80,
    maxStamina: 100,
    restTurns: 0,
    loyalty: 80,
    equippedStratagems: [],
    equipment: {},
    owned: false,
    tasks: { siegesWon: 0, duelsWon: 0, stratagemsHit: 0, troopsKilled: 0, completedTasks: [] },
  };
}

/**
 * 目標城守軍組建（共用）：App 開戰與進攻選擇的防禦預估都用這一份，
 * 守將、兵種輪流分配、兵力平分、魚鱗陣完全一致，防禦力才對得起來。
 * 守方武將＝實際駐守該城的武將（最多 5 位），兵力＝城池守軍總量精確分配
 * （受防禦預案上限），無駐將時只有守城民兵隊帶城兵出戰。
 */
export function buildCityDefenders(target: MapNode, allGenerals: General[]): CityDefenderMember[] {
  const garrisonEntries = Object.entries(target.garrisonTroops).filter(([, c]) => c > 0);
  const garrisonTotal = garrisonEntries.reduce((sum, [, c]) => sum + c, 0);
  const stationedGens = allGenerals
    .filter(
      (g) =>
        g.faction === target.owner &&
        g.cityId === target.id &&
        !g.transfer &&
        !g.capturedBy &&
        g.owned
    )
    .sort((a, b) => b.stats.tong + b.stats.wu - (a.stats.tong + a.stats.wu))
    .slice(0, 5);
  const defTotal = Math.min(garrisonTotal, target.defensePreset.maxTroops || garrisonTotal);
  if (stationedGens.length > 0 && defTotal > 0) {
    const base = Math.floor(defTotal / stationedGens.length);
    const rem = defTotal - base * stationedGens.length;
    return stationedGens.map((g, idx) => ({
      general: g,
      unitId: garrisonEntries[idx % garrisonEntries.length]?.[0] || 't1_militia',
      troops: Math.max(1, base + (idx < rem ? 1 : 0)),
      formation: 'yulin' as FormationId,
    }));
  }
  return [
    {
      general: makeCityMilitiaGeneral(),
      unitId: garrisonEntries[0]?.[0] || 't1_militia',
      troops: Math.max(1, defTotal),
      formation: 'yulin' as FormationId,
    },
  ];
}

/**
 * 目標城防禦力預估（與戰鬥全體攻擊預覽同一公式）：
 * 守軍照 buildCityDefenders 出戰、照開戰出生點站位，逐隊用
 * combinedDefensePointsFor 算防禦點（有效統率含裝備／羈絆／疲勞），
 * 攻城且城門未破再 ×1.15 城防。進戰鬥後變陣／移動／受傷，數字會跟著變。
 */
export function estimateCityDefense(
  target: MapNode,
  allGenerals: General[],
  attackerCount = 0
): CityDefenseBreakdown {
  const members = buildCityDefenders(target, allGenerals);
  const isSiege = target.type === 'city' || target.type === 'pass';
  const gridSize: 8 | 10 = isSiege ? 10 : 8;
  const terrain = generateBattleTerrain(gridSize, isSiege, target.battlefieldTheme);
  const isNavalBattle = target.battlefieldTheme === 'river' || target.type === 'ferry';

  // 出生點比照 createBattleState：攻方先占左側，守方預設右側、自訂站位優先，不重疊
  const used = new Set<string>();
  for (let i = 0; i < attackerCount; i++) {
    used.add(`1,${Math.min(gridSize - 2, 2 + i * 2)}`);
  }
  const pickSpawn = (prefX: number | undefined, prefY: number | undefined, dx: number, dy: number): [number, number] => {
    const cx = prefX !== undefined ? Math.max(0, Math.min(gridSize - 1, prefX)) : dx;
    const cy = prefY !== undefined ? Math.max(0, Math.min(gridSize - 1, prefY)) : dy;
    if (!used.has(`${cx},${cy}`)) {
      used.add(`${cx},${cy}`);
      return [cx, cy];
    }
    for (let r = 1; r < gridSize * 2; r++) {
      for (let ox = -r; ox <= r; ox++) {
        for (let oy = -r; oy <= r; oy++) {
          if (Math.abs(ox) + Math.abs(oy) !== r) continue;
          const nx = cx + ox;
          const ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= gridSize || ny >= gridSize) continue;
          if (used.has(`${nx},${ny}`)) continue;
          used.add(`${nx},${ny}`);
          return [nx, ny];
        }
      }
    }
    return [cx, cy];
  };

  const presetPositions = target.defensePreset?.gridPositions || [];
  const fakeUnits: BattleUnit[] = members.map((m, idx) => {
    const custom = presetPositions.find((pos) => pos.generalId === m.general.id);
    const [x, y] = pickSpawn(
      custom?.x,
      custom?.y,
      isSiege ? gridSize - 3 : gridSize - 2,
      Math.min(gridSize - 2, 2 + idx * 2)
    );
    return {
      id: `defender_${m.general.id}_${idx}`,
      side: 'defender',
      faction: target.owner,
      generalId: m.general.id,
      generalName: m.general.name,
      stats: { ...m.general.stats },
      stamina: m.general.stamina,
      maxStamina: m.general.maxStamina,
      morale: 85,
      unitId: m.unitId,
      troops: m.troops,
      maxTroops: m.troops,
      x,
      y,
      formation: m.formation,
      moved: false,
      movedTiles: 0,
      acted: false,
      formationChanged: false,
      status: {
        confusedTurns: 0, tauntedById: null, slowedTurns: 0, burnTurns: 0,
        chainedTurns: 0, defDebuffTurns: 0, defDebuffRatio: 0, hidden: false,
        kuroActive: false, caochuanActive: false, noRetreatTurns: 0,
        noCounterTurns: 0, immuneControlUsed: false, diluUsed: false,
      },
      cooldowns: {},
      equippedStratagems: [...m.general.equippedStratagems],
      equipment: { ...m.general.equipment },
      rank: m.general.rank,
    };
  });

  const defenders = fakeUnits.map((u) => {
    const tong = getEffectiveStats(u, fakeUnits).tong;
    const tile = terrain[u.y]?.[u.x] ?? 'plain';
    const points = combinedDefensePointsFor({
      troops: u.troops,
      unitId: u.unitId,
      tong,
      formation: u.formation,
      terrain: tile,
      morale: u.morale,
      hasSunzi: u.equipment.book === 'sunzi',
      isNavalBattle,
    });
    return {
      generalName: u.generalName,
      unitName: UNIT_MAP[u.unitId]?.name ?? u.unitId,
      troops: u.troops,
      tong,
      formationName: FORMATIONS[u.formation].name,
      terrainName: TERRAIN_INFO[tile].name,
      defensePoints: Math.round(points),
      rawPoints: points,
    };
  });
  const baseRaw = defenders.reduce((sum, d) => sum + d.rawPoints, 0);
  const siegeMult = isSiege && target.gateHp > 0 ? 1.15 : 1;
  const defenseScore = Math.round(baseRaw * siegeMult);
  const baseDefensePoints = Math.round(baseRaw);
  const garrisonTotal = Object.values(target.garrisonTroops).reduce(
    (sum, c) => sum + Math.max(0, c),
    0
  );
  const defenderTroops = defenders.reduce((sum, d) => sum + d.troops, 0);
  const noteLines = [
    ...(defenderTroops < garrisonTotal
      ? [`城內守軍共 ${garrisonTotal}，防禦預案上限 ${defenderTroops}，實際出戰 ${defenderTroops} 兵`]
      : []),
    ...defenders.map(
      (d) =>
        `${d.generalName}（${d.unitName}・${d.formationName}・${d.terrainName}）統 ${d.tong}／兵 ${d.troops} → 防禦點 ${d.defensePoints}`
    ),
    siegeMult > 1
      ? `守軍防禦點合計 ${baseDefensePoints} × 城防 1.15（城門未破）＝ 防禦力 ${defenseScore}（小數四捨五入）`
      : `守軍防禦點合計 ${baseDefensePoints} ＝ 防禦力 ${defenseScore}（無城防加成）`,
    '與進戰鬥後全體攻擊預覽同一公式；戰鬥中守軍變陣、移動換地形或受傷後，防禦力會跟著變。',
  ];
  return {
    defenseScore,
    baseDefensePoints,
    siegeMult,
    defenders: defenders.map(({ rawPoints: _raw, ...rest }) => rest),
    noteLines,
  };
}

/**
 * 驗證進攻選擇：至少 1 將 1 部隊、最多 5 將、每隊至少 1000 兵、
 * 每將不超過統兵上限、每種兵合計不超過出發城守軍與總兵池（取較小者）。
 * 超過上限直接擋下並寫明是哪個上限，不偷偷截斷改數字。
 */
export function validateAttackAssignments(params: {
  assignments: AttackAssignment[];
  origin: MapNode;
  target: MapNode;
  generals: General[];
  /** 全部武將（含敵方守將）：算目標城防禦力用；沒傳就用 generals */
  allGenerals?: General[];
  nodes: MapNode[];
  troopPool: Record<string, number>;
}): AttackSetupValidation {
  const { assignments, origin, target, generals, nodes, troopPool } = params;
  const allGenerals = params.allGenerals ?? generals;
  const errors: string[] = [];
  if (assignments.length === 0) errors.push('至少要選 1 位大將帶 1支部隊才能進攻');
  if (assignments.length > MAX_ATTACK_GENERALS)
    errors.push(`最多選 ${MAX_ATTACK_GENERALS} 位大將（現在選了 ${assignments.length} 位）`);

  const seen = new Set<string>();
  const troopsByUnit: Record<string, number> = {};
  let totalTroops = 0;
  let attackScore = 0;

  for (const a of assignments) {
    const general = generals.find((g) => g.id === a.generalId);
    if (!general) {
      errors.push('有選到的武將不存在，請重新選擇');
      continue;
    }
    if (seen.has(a.generalId)) errors.push(`${general.name} 重複選擇了`);
    seen.add(a.generalId);
    const blocked = attackGeneralBlockReason(general, origin, nodes);
    if (blocked) errors.push(`${general.name}：${blocked}`);
    const unit = UNIT_MAP[a.unitId];
    if (!unit) {
      errors.push(`${general.name} 選的兵種不存在`);
      continue;
    }
    if (!Number.isFinite(a.troops) || a.troops < MIN_ASSIGNMENT_TROOPS)
      errors.push(`${general.name} 至少要帶 ${MIN_ASSIGNMENT_TROOPS} 兵（現在 ${a.troops}）`);
    const cap = getCommandCap(general);
    if (a.troops > cap)
      errors.push(`${general.name} 統兵上限 ${cap}，不能帶 ${a.troops} 兵`);
    troopsByUnit[a.unitId] = (troopsByUnit[a.unitId] || 0) + Math.max(0, a.troops);
    totalTroops += Math.max(0, a.troops);
    attackScore +=
      (Math.max(0, a.troops) / 1000) *
      unit.atk *
      ((50 + general.stats.wu * 0.3 + general.stats.tong * 0.2) / 100);
  }

  for (const [unitId, sum] of Object.entries(troopsByUnit)) {
    const unitName = UNIT_MAP[unitId]?.name ?? unitId;
    const garrison = origin.garrisonTroops[unitId] || 0;
    const pool = troopPool[unitId] || 0;
    if (sum > garrison)
      errors.push(`${unitName} 合計派 ${sum}，超過${origin.name}城內守軍 ${garrison}`);
    if (sum > pool) errors.push(`${unitName} 合計派 ${sum}，超過總兵池 ${pool}`);
  }

  // 目標城防禦預估：與進戰鬥後全體攻擊預覽同一公式（守將／陣型／地形／城防全計入），
  // 不再用平均統率 60 的簡化算法，兩處防禦力數字對得起來（第十一輪小修）。
  const targetGarrisonTroops = Object.values(target.garrisonTroops).reduce(
    (sum, c) => sum + Math.max(0, c),
    0
  );
  const defenseBreakdown = estimateCityDefense(target, allGenerals, assignments.length);
  const defenseScore = defenseBreakdown.defenseScore;
  attackScore = Math.round(attackScore);
  const ratio = defenseScore > 0 ? attackScore / defenseScore : 2;
  const estimateLabel =
    assignments.length === 0
      ? '先選大將和部隊，這裡會顯示攻防預估'
      : ratio >= 1.3
        ? '我方攻擊明顯較強，勝算高（還是要小心計謀和城牆）'
        : ratio >= 0.9
          ? '雙方接近，要靠陣型、計謀和操作取勝'
          : ratio >= 0.6
            ? '我方較弱，建議多派兵或換強將再打'
            : '我方明顯較弱，這樣打很危險，建議先徵兵或調兵';

  return {
    ok: errors.length === 0,
    errors,
    totalTroops,
    troopsByUnit,
    attackScore,
    defenseScore,
    defenseBreakdown,
    targetGarrisonTroops,
    estimateLabel,
  };
}
