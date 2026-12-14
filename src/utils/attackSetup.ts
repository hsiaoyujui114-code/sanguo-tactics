// 第十輪進攻選擇流程（Alan 2026-12-14）：
// 按「我要進攻」後先選大將與部隊——每位大將自己選兵種、自己選派多少兵，
// 選完按「進攻○○」才進戰鬥，戰場單位與選擇一一對應，不自動平分、不換兵種。
// 這支檔案是純驗證＋預估邏輯，畫面（AttackSetupModal）與 App 出兵都讀同一份。
import { getCommandCap } from '../data/generals';
import { UNIT_MAP } from '../data/units';
import type { General, MapNode } from '../types/game';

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
  targetGarrisonTroops: number;
  estimateLabel: string;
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
  nodes: MapNode[];
  troopPool: Record<string, number>;
}): AttackSetupValidation {
  const { assignments, origin, target, generals, nodes, troopPool } = params;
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

  // 目標城防禦預估：守軍逐兵種防禦點（統率用駐守武將平均，沒有駐將用 60）
  // ＋城門城牆城防加成；只是出兵前參考，不保證勝負。
  const stationed = generals.filter(
    (g) => g.faction === target.owner && g.cityId === target.id && !g.transfer && !g.capturedBy && g.owned
  );
  const avgTong =
    stationed.length > 0
      ? stationed.reduce((s, g) => s + g.stats.tong, 0) / stationed.length
      : 60;
  let targetGarrisonTroops = 0;
  let defenseScore = 0;
  for (const [unitId, count] of Object.entries(target.garrisonTroops)) {
    if (count <= 0) continue;
    targetGarrisonTroops += count;
    const def = UNIT_MAP[unitId]?.def ?? 40;
    defenseScore += (count / 1000) * def * ((50 + avgTong * 0.5) / 100);
  }
  if (target.gateHp > 0) defenseScore *= 1.15; // 城門未破的城防
  attackScore = Math.round(attackScore);
  defenseScore = Math.round(defenseScore);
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
    targetGarrisonTroops,
    estimateLabel,
  };
}
