// 第十一輪小修回歸測試（第十輪實測 2 個輕微問題）：
// 1. 部分攻擊按鈕不能施放時直接停用並寫原因，與全體攻擊一致。
// 2. 進攻選擇視窗防禦力與進戰鬥全體攻擊預覽同一公式，數字對得起來＋明細。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import {
  buildCityDefenders,
  estimateCityDefense,
  validateAttackAssignments,
} from '../../utils/attackSetup';
import {
  combinedAttackAvailability,
  createBattleState,
  executeAllOutAttack,
  executePartialAttack,
  previewAllOutAttack,
} from '../battleEngine';
import type { BattleState, General } from '../../types/game';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

function makeBattle(attackerCount = 5): BattleState {
  const nodes = createMapNodes('standard_3k', true, 'shu');
  const node = nodes.find((n) => n.id === 'changan') ?? nodes[0];
  const gens = createInitialGenerals('shu', false, [
    'liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang',
  ]);
  const byId = (id: string) => gens.find((g) => g.id === id)!;
  const atkIds = ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang'].slice(0, attackerCount);
  return createBattleState({
    mode: 'quick',
    node: { ...node, owner: 'wei' },
    attackerFaction: 'shu',
    defenderFaction: 'wei',
    attackers: atkIds.map((id) => ({
      general: byId(id), unitId: 't1_militia', troops: 6000, formation: 'fengshi' as const,
    })),
    defenders: [
      { general: byId('zhaoyun'), unitId: 't1_militia', troops: 20000, formation: 'fangyuan' },
    ],
    weather: 'sunny',
    isAutoAttacker: false,
    isAutoDefender: true,
    originNodeId: 'hanzhong',
  });
}

describe('部分攻擊按鈕可用狀態（與全體一致）', () => {
  it('能用時 canOpen、無短原因；全體攻擊後無人可參戰直接停用寫原因', () => {
    const battle = makeBattle(4);
    const before = combinedAttackAvailability(battle, 'attacker', 'partial');
    expect(before.canOpen).toBe(true);
    expect(before.shortReason).toBeNull();
    expect(before.eligibleCount).toBe(4);

    const afterAll = executeAllOutAttack(battle, 'attacker');
    const partial = combinedAttackAvailability(afterAll, 'attacker', 'partial');
    expect(partial.canOpen).toBe(false);
    expect(partial.shortReason).toBe('無人可參戰');
    expect(partial.reasons.join('')).toContain('無人可參戰');
    const all = combinedAttackAvailability(afterAll, 'attacker', 'all');
    expect(all.canOpen).toBe(false);
    expect(all.shortReason).toContain('冷卻');
  });

  it('本回合已用過部分攻擊：停用並寫「本回合已用過」', () => {
    const battle = makeBattle(5);
    const ids = battle.units.filter((u) => u.side === 'attacker').slice(0, 2).map((u) => u.id);
    const next = executePartialAttack(battle, 'attacker', ids);
    const avail = combinedAttackAvailability(next, 'attacker', 'partial');
    expect(avail.canOpen).toBe(false);
    expect(avail.shortReason).toBe('本回合已用過');
    expect(avail.reasons.join('')).toContain('本回合已用過');
    // 還剩 3 位可參戰，停用純粹是因為本回合用過，不是人數不足
    expect(avail.eligibleCount).toBe(3);
  });

  it('人數不足／敵軍回合：停用並寫短原因', () => {
    const two = makeBattle(2);
    const avail = combinedAttackAvailability(two, 'attacker', 'partial');
    expect(avail.canOpen).toBe(false);
    expect(avail.shortReason).toBe('人數不足');
    const enemyTurn = { ...makeBattle(4), activeSide: 'defender' as const };
    expect(combinedAttackAvailability(enemyTurn, 'attacker', 'partial').shortReason).toBe('敵軍回合');
    expect(combinedAttackAvailability(enemyTurn, 'attacker', 'all').canOpen).toBe(false);
  });

  it('戰鬥畫面兩個合擊按鈕都讀可用狀態停用＋短原因（標頭與側欄）', () => {
    const board = readSrc('../../components/BattleBoard.tsx');
    expect(board).toContain('combinedAttackAvailability');
    expect(board).toContain('disabled={!partialAvail.canOpen}');
    expect(board).toContain('disabled={!allAvail.canOpen}');
    expect(board).toContain('partialAvail.shortReason');
    expect(board).toContain('部分攻擊目前不能用');
    // 舊寫法（部分攻擊只看回合、看起來能點）已移除
    expect(board).not.toContain("disabled={!isPlayerTurn || battle.finished || Boolean(battle.duel)}\n                  title=\"勾選一部分武將一起攻擊");
  });
});

describe('防禦力統一：進攻選擇視窗＝戰鬥全體攻擊預覽', () => {
  function setup(stationed: boolean) {
    const nodes = createMapNodes('standard_3k', true, 'shu');
    const origin = {
      ...(nodes.find((n) => n.id === 'hanzhong') ?? nodes[0]),
      owner: 'shu' as const,
      garrisonTroops: { t1_militia: 20000, t1_short_bow: 8000 },
    };
    const target = {
      ...(nodes.find((n) => n.id === 'changan') ?? nodes[1]),
      owner: 'wei' as const,
      garrisonTroops: { t1_militia: 18000, t1_short_bow: 12000 },
    };
    const playerGens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei'])
      .filter((g) => ['liubei', 'guanyu', 'zhangfei'].includes(g.id))
      .map((g) => ({ ...g, cityId: origin.id, transfer: null, capturedBy: null }));
    const weiGens: General[] = stationed
      ? createInitialGenerals('wei', false, ['caocao', 'xiahoudun'])
          .filter((g) => ['caocao', 'xiahoudun'].includes(g.id))
          .map((g) => ({
          ...g,
          faction: 'wei' as const,
          owned: true,
          cityId: target.id,
          transfer: null,
          capturedBy: null,
        }))
      : [];
    const allGenerals = [...playerGens, ...weiGens] as General[];
    const assignments = [
      { generalId: 'liubei', unitId: 't1_militia', troops: 8000 },
      { generalId: 'guanyu', unitId: 't1_short_bow', troops: 6000 },
      { generalId: 'zhangfei', unitId: 't1_militia', troops: 4000 },
    ];
    const validation = validateAttackAssignments({
      assignments,
      origin,
      target,
      generals: playerGens as General[],
      allGenerals,
      nodes,
      troopPool: { t1_militia: 30000, t1_short_bow: 12000 },
    });
    const battle = createBattleState({
      mode: 'quick',
      node: target,
      attackerFaction: 'shu',
      defenderFaction: 'wei',
      attackers: assignments.map((a) => ({
        general: allGenerals.find((g) => g.id === a.generalId)!,
        unitId: a.unitId,
        troops: a.troops,
        formation: 'fengshi' as const,
      })),
      defenders: buildCityDefenders(target, allGenerals),
      weather: 'sunny',
      isAutoAttacker: false,
      isAutoDefender: true,
      originNodeId: origin.id,
    });
    return { origin, target, allGenerals, validation, battle };
  }

  it('無駐將（守城民兵隊）：兩處防禦力完全相同，明細含城防 ×1.15', () => {
    const { validation, battle } = setup(false);
    const preview = previewAllOutAttack(battle, 'attacker');
    expect(validation.defenseScore).toBe(preview.defenseScore);
    expect(validation.defenseBreakdown.siegeMult).toBe(1.15);
    expect(validation.defenseBreakdown.defenders[0].generalName).toBe('守城民兵隊');
    expect(validation.defenseBreakdown.defenders[0].tong).toBe(45);
    expect(validation.defenseBreakdown.noteLines.join('')).toContain('城防 1.15');
    expect(validation.defenseBreakdown.noteLines.join('')).toContain('同一公式');
  });

  it('有駐守守將：用守將真實統率，兩處防禦力完全相同', () => {
    const { target, allGenerals, validation, battle } = setup(true);
    const preview = previewAllOutAttack(battle, 'attacker');
    expect(validation.defenseScore).toBe(preview.defenseScore);
    expect(validation.defenseBreakdown.defenders.map((d) => d.generalName)).toContain('曹操');
    // 明細逐隊防禦點合計（四捨五入誤差 ≤ 隊數）對得上城防前合計
    const sum = validation.defenseBreakdown.defenders.reduce((s, d) => s + d.defensePoints, 0);
    expect(Math.abs(sum - validation.defenseBreakdown.baseDefensePoints)).toBeLessThanOrEqual(
      validation.defenseBreakdown.defenders.length
    );
    expect(estimateCityDefense(target, allGenerals, 3).defenseScore).toBe(validation.defenseScore);
  });

  it('畫面有防禦力明細、App 傳全部武將、開戰共用守軍組建、離線版本更新', () => {
    const modal = readSrc('../../components/AttackSetupModal.tsx');
    expect(modal).toContain('防禦力明細');
    expect(modal).toContain('defenseBreakdown.noteLines');
    expect(modal).toContain('allGenerals');
    const app = readSrc('../../App.tsx');
    expect(app).toContain('allGenerals={generals}');
    expect(app).toContain('buildCityDefenders(targetNode, generals)');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v14');
  });
});
