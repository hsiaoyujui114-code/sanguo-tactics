// 第四輪：引擎單元測試（vitest）。傷害公式、克制、計謀成功率——
// 之前很多 bug 都是測試一跑就抓到的，這裡先把核心公式鎖住。
import { describe, expect, it } from 'vitest';
import {
  calculatePhysicalDamage,
  calculateStratagemChance,
  getCounterMultiplier,
  getFormationAttackMult,
  getFormationDefenseMult,
  manhattan,
} from '../combat';
import { createBattleState } from '../battleEngine';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import type { BattleState, BattleUnit } from '../../types/game';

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

function unitOf(state: BattleState, side: 'attacker' | 'defender'): BattleUnit {
  return state.units.find((u) => u.side === side)!;
}

describe('manhattan', () => {
  it('算曼哈頓距離', () => {
    expect(manhattan(0, 0, 3, 4)).toBe(7);
    expect(manhattan(2, 2, 2, 2)).toBe(0);
  });
});

describe('克制倍率', () => {
  it('騎克弓、弓克步、步克騎都要 > 1（順克 1.25）', () => {
    expect(getCounterMultiplier('cavalry', 'archer', 't1_light_cav', 't1_short_bow')).toBeGreaterThan(1);
    expect(getCounterMultiplier('archer', 'infantry', 't1_short_bow', 't1_militia')).toBeGreaterThan(1);
    expect(getCounterMultiplier('infantry', 'cavalry', 't1_militia', 't1_light_cav')).toBeGreaterThan(1);
  });
  it('同類對打是 1.0', () => {
    expect(getCounterMultiplier('infantry', 'infantry', 't1_militia', 't1_militia')).toBe(1);
  });
  it('藤甲兵物理傷要打折（physicalResist 0.5）', () => {
    const vsRattan = getCounterMultiplier('infantry', 'infantry', 't1_militia', 't3_tengjia');
    const vsNormal = getCounterMultiplier('infantry', 'infantry', 't1_militia', 't1_militia');
    expect(vsRattan).toBeLessThan(vsNormal);
  });
});

describe('陣形倍率', () => {
  it('鋒矢陣騎兵攻擊 +25%', () => {
    expect(getFormationAttackMult('fengshi', 'cavalry', false, false)).toBeCloseTo(1.25);
  });
  it('魚鱗陣步兵防禦 +20%', () => {
    expect(getFormationDefenseMult('yulin', 'infantry', false)).toBeCloseTo(1.2);
  });
});

describe('傷害公式', () => {
  it('未知兵種不崩潰、傷害為 0', () => {
    const state = makeState();
    const atk = { ...unitOf(state, 'attacker'), unitId: 'no_such_unit' };
    const def = unitOf(state, 'defender');
    expect(calculatePhysicalDamage(state, atk, def).damage).toBe(0);
  });
  it('民兵打民兵有正傷害、且有傷害下限', () => {
    const state = makeState();
    const { damage, isCrit } = calculatePhysicalDamage(state, unitOf(state, 'attacker'), unitOf(state, 'defender'));
    expect(damage).toBeGreaterThanOrEqual(15);
    expect(typeof isCrit).toBe('boolean');
  });
  it('兵多打兵少傷害比較高', () => {
    const state = makeState();
    const atk = unitOf(state, 'attacker');
    const def = unitOf(state, 'defender');
    const big = calculatePhysicalDamage(state, { ...atk, troops: 50000 }, def).damage;
    const small = calculatePhysicalDamage(state, { ...atk, troops: 5000 }, def).damage;
    expect(big).toBeGreaterThan(small);
  });
});

describe('計謀成功率', () => {
  it('回傳 0~1 之間的機率，智力越高成功率不低', () => {
    const state = makeState();
    const atk = unitOf(state, 'attacker');
    const def = unitOf(state, 'defender');
    const low = calculateStratagemChance(
      { ...atk, stats: { ...atk.stats, zhi: 40 } },
      def,
      state.units,
      'fire'
    ).successRate;
    const high = calculateStratagemChance(
      { ...atk, stats: { ...atk.stats, zhi: 95 } },
      def,
      state.units,
      'fire'
    ).successRate;
    expect(low).toBeGreaterThanOrEqual(0);
    expect(low).toBeLessThanOrEqual(1);
    expect(high).toBeGreaterThanOrEqual(low);
  });
});
