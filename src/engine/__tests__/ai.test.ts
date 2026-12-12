// 第四輪：戰略 AI 決策單元測試——AI 要可以移動，而且要挑弱的打，
// 不是隨機亂走、不是原地空轉、不是去打打不贏的硬城。
import { describe, expect, it } from 'vitest';
import {
  chooseAiMarch,
  chooseAiReinforce,
  garrisonTotal,
  pickWeakestEnemy,
  scoreAiTarget,
} from '../../utils/ai';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import type { MapNode } from '../../types/game';

function tinyMap(): MapNode[] {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  // 只留三座相鄰城做決策測試：AI 在 A，鄰居 B 是中立弱城、C 是玩家強城
  const a = nodes.find((n) => n.id === 'xuchang')!;
  const b = nodes.find((n) => n.id === 'luoyang')!;
  const c = nodes.find((n) => n.id === 'ye')!;
  const clone = (n: MapNode, owner: MapNode['owner'], garrison: number): MapNode => ({
    ...n,
    owner,
    garrisonTroops: { t1_militia: garrison },
    neighbors: [],
  });
  const A = clone(a, 'wei', 30000);
  const B = clone(b, 'neutral', 8000);
  const C = clone(c, 'shu', 50000);
  A.neighbors = [B.id, C.id];
  B.neighbors = [A.id];
  C.neighbors = [A.id];
  return [A, B, C];
}

describe('scoreAiTarget', () => {
  it('中立弱城分數高於玩家強城', () => {
    const [A, B, C] = tinyMap();
    const weakNeutral = scoreAiTarget(A, B, { aiFaction: 'wei', playerFaction: 'shu', allowAttackPlayer: true, attackerTroops: 30000 });
    const strongPlayer = scoreAiTarget(A, C, { aiFaction: 'wei', playerFaction: 'shu', allowAttackPlayer: true, attackerTroops: 30000 });
    expect(weakNeutral).toBeGreaterThan(strongPlayer);
    expect(weakNeutral).toBeGreaterThan(0);
  });
  it('不准打玩家時玩家城分數是負的', () => {
    const [A, , C] = tinyMap();
    expect(scoreAiTarget(A, C, { aiFaction: 'wei', playerFaction: 'shu', allowAttackPlayer: false, attackerTroops: 3000 })).toBeLessThanOrEqual(0);
  });
  it('守軍比我方強 1.5 倍以上不打（不送死）', () => {
    const [A, , C] = tinyMap();
    expect(scoreAiTarget(A, C, { aiFaction: 'wei', playerFaction: 'shu', allowAttackPlayer: true, attackerTroops: 10000 })).toBeLessThanOrEqual(0);
  });
});

describe('chooseAiMarch', () => {
  it('挑中立弱城而不是玩家強城，而且真的會動（不回 null）', () => {
    const nodes = tinyMap();
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const decision = chooseAiMarch({ nodes, generals: gens, aiFaction: 'wei', playerFaction: 'shu', allowAttackPlayer: true });
    expect(decision).not.toBeNull();
    expect(decision!.toId).toBe(nodes[1].id); // 中立弱城 B
  });
  it('玩家城變弱時就會改打玩家城', () => {
    const nodes = tinyMap();
    nodes[1].garrisonTroops = { t1_militia: 90000 }; // 中立城變硬
    nodes[2].garrisonTroops = { t1_militia: 5000 }; // 玩家城變弱
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const decision = chooseAiMarch({ nodes, generals: gens, aiFaction: 'wei', playerFaction: 'shu', allowAttackPlayer: true });
    expect(decision).not.toBeNull();
    expect(decision!.toId).toBe(nodes[2].id); // 玩家弱城 C
  });
  it('AI 沒有城就沒有決策', () => {
    const nodes = tinyMap().map((n) => ({ ...n, owner: 'shu' as const }));
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    expect(chooseAiMarch({ nodes, generals: gens, aiFaction: 'wei', playerFaction: 'shu', allowAttackPlayer: true })).toBeNull();
  });
});

describe('chooseAiReinforce', () => {
  it('沒目標可打時會增援最弱的己方城', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const owned = nodes.filter((n) => n.owner === 'wei');
    expect(owned.length).toBeGreaterThanOrEqual(1);
    // 造一個人工情境：兩座魏城相鄰，一強一弱
    const [strong, weak] = [nodes[0], nodes[1]];
    const testNodes: MapNode[] = [
      { ...strong, id: 's1', owner: 'wei', garrisonTroops: { t1_militia: 40000 }, neighbors: ['s2'] },
      { ...weak, id: 's2', owner: 'wei', garrisonTroops: { t1_militia: 2000 }, neighbors: ['s1'] },
    ];
    const r = chooseAiReinforce({ nodes: testNodes, aiFaction: 'wei' });
    expect(r).not.toBeNull();
    expect(r!.toId).toBe('s2');
    expect(r!.troops).toBeGreaterThan(0);
  });
});

describe('garrisonTotal / pickWeakestEnemy', () => {
  it('守軍總數是各兵種加總', () => {
    const [A] = tinyMap();
    expect(garrisonTotal(A)).toBe(30000);
  });
  it('挑兵最少的敵軍，其次士氣最低', () => {
    const enemies = [
      { troops: 20000, morale: 50, x: 5, y: 5 },
      { troops: 5000, morale: 80, x: 1, y: 1 },
      { troops: 5000, morale: 20, x: 9, y: 9 },
    ];
    expect(pickWeakestEnemy(enemies, 0, 0)).toBe(enemies[2]);
  });
});
