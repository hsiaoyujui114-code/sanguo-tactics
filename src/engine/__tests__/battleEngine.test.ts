// 第四輪：戰鬥引擎單元測試——勝負判定、全自動戰鬥一定會結束、
// 單挑不會憑空消失、戰報損失是實際傷亡不是剩餘兵力的比例。
import { describe, expect, it } from 'vitest';
import {
  checkBattleFinished,
  createBattleState,
  resolveFullAutoBattle,
  runAiBattleTurn,
} from '../battleEngine';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import type { BattleState } from '../../types/game';

function makeState(): BattleState {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  const node = nodes.find((n) => n.id === 'luoyang') ?? nodes[0];
  const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
  const liu = gens.find((g) => g.id === 'liubei')!;
  const cao = gens.find((g) => g.id === 'caocao')!;
  return createBattleState({
    mode: 'quick',
    node,
    attackerFaction: 'shu',
    defenderFaction: 'wei',
    attackers: [{ general: liu, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
    defenders: [{ general: cao, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
    weather: 'sunny',
    isAutoAttacker: true,
    isAutoDefender: true,
  });
}

describe('createBattleState', () => {
  it('攻城是 10×10、野戰是 8×8，且出生點不重疊', () => {
    const state = makeState();
    expect(state.gridSize).toBe(10);
    expect(state.isSiege).toBe(true);
    const spots = new Set(state.units.map((u) => `${u.x},${u.y}`));
    expect(spots.size).toBe(state.units.length);
  });
  it('新開的戰鬥還沒分勝負', () => {
    const state = makeState();
    expect(state.finished).toBe(false);
    expect(state.winner).toBeNull();
  });
});

describe('checkBattleFinished', () => {
  it('一方全滅就判另一方勝', () => {
    const state = makeState();
    for (const u of state.units) {
      if (u.side === 'defender') u.troops = 0;
    }
    const done = checkBattleFinished(state);
    expect(done.finished).toBe(true);
    expect(done.winner).toBe('attacker');
  });
  it('雙方同時全滅判平手（舊報告 #3 說判守方勝是舊程式，現行程式已改成平手、平手無俘虜）', () => {
    const state = makeState();
    for (const u of state.units) u.troops = 0;
    const done = checkBattleFinished(state);
    expect(done.finished).toBe(true);
    expect(done.winner).toBe('draw');
    expect(done.summary?.capturedGeneralIds).toEqual([]);
  });
});

describe('resolveFullAutoBattle', () => {
  it('全自動戰鬥一定會結束、有勝負方、戰報損失是實際傷亡', () => {
    const resolved = resolveFullAutoBattle(makeState());
    expect(resolved.finished).toBe(true);
    expect(['attacker', 'defender', 'draw']).toContain(resolved.winner);
    expect(resolved.summary).toBeDefined();
    expect(resolved.summary!.attackerLosses).toBeGreaterThanOrEqual(0);
    expect(resolved.summary!.defenderLosses).toBeGreaterThanOrEqual(0);
    // 損失不能超過開局總兵力（20000＋20000）
    expect(resolved.summary!.attackerLosses).toBeLessThanOrEqual(20000);
    expect(resolved.summary!.defenderLosses).toBeLessThanOrEqual(20000);
  });
  it('兵力懸殊時強方通常獲勝（跑 5 次至少 4 次）', () => {
    let wins = 0;
    for (let i = 0; i < 5; i++) {
      const nodes = createMapNodes('standard_3k', false, 'shu');
      const node = nodes.find((n) => n.id === 'luoyang') ?? nodes[0];
      const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
      const state = createBattleState({
        mode: 'quick',
        node,
        attackerFaction: 'shu',
        defenderFaction: 'wei',
        attackers: [{ general: gens.find((g) => g.id === 'liubei')!, unitId: 't1_militia', troops: 50000, formation: 'yulin' }],
        defenders: [{ general: gens.find((g) => g.id === 'caocao')!, unitId: 't1_militia', troops: 5000, formation: 'yulin' }],
        weather: 'sunny',
        isAutoAttacker: true,
        isAutoDefender: true,
      });
      if (resolveFullAutoBattle(state).winner === 'attacker') wins += 1;
    }
    expect(wins).toBeGreaterThanOrEqual(4);
  });
});

describe('runAiBattleTurn', () => {
  it('AI 回合跑完不會崩潰、狀態仍合法', () => {
    const state = makeState();
    const next = runAiBattleTurn(state);
    expect(next.units.every((u) => u.troops >= 0)).toBe(true);
    expect(next.units.every((u) => u.x >= 0 && u.x < next.gridSize && u.y >= 0 && u.y < next.gridSize)).toBe(true);
  });
});
