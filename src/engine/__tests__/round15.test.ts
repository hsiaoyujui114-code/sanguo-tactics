// 第十五輪：工事齊射/守城補給帳目、埋火球引爆、火攻與熊手入口
import { describe, expect, it } from 'vitest';
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { fileURLToPath } from 'node:url';
// @ts-ignore
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');
import { createInitialGenerals } from '../../data/generals';
import { createMapNodes } from '../../data/maps';
import { createBattleState, endBattleSideTurn, sallyOutUnit, tacticForUnit } from '../battleEngine';

function battle() {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  const node = nodes.find((n) => n.id === 'changan')!;
  const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
  const g = (id: string) => gens.find((x) => x.id === id)!;
  const wei = gens.filter((x) => x.faction === 'wei').slice(0, 1);
  return createBattleState({
    mode: 'quick', node, attackerFaction: 'shu', defenderFaction: 'wei',
    attackers: [{ general: g('zhugeliang'), unitId: 't1_militia', troops: 20000, x: 2, y: 2 }],
    defenders: wei.map((w) => ({ general: w, unitId: 't1_militia', troops: 50000, x: 4, y: 2 })),
    weather: 'sunny', isAutoAttacker: false, isAutoDefender: false,
  } as any);
}

describe('第十五輪工事帳目與埋火球', () => {
  it('箭樓500傷與守城補給回兵500都寫日誌，帳對得起來', () => {
    const b: any = battle();
    b.fortifications = [{ id: 'f1', kind: 'arrowTower', side: 'attacker', x: 3, y: 2, hp: 2500, maxHp: 2500, builtBy: '諸葛亮' }];
    const after = endBattleSideTurn(b);
    const logs = after.logs.join('\n');
    expect(logs).toContain('箭樓齊射');
    expect(logs).toContain('造成 500 傷（兵力 50000→49500）');
    expect(logs).toContain('守城補給');
    expect(logs).toContain('回兵 500（兵力 49500→50000）');
    expect(after.units.find((u: any) => u.side === 'defender')!.troops).toBe(50000);
  });
  it('投石台700傷扣完回兵500，淨少200且日誌寫明', () => {
    const b: any = battle();
    b.fortifications = [{ id: 'f1', kind: 'catapult', side: 'attacker', x: 3, y: 2, hp: 2500, maxHp: 2500, builtBy: '諸葛亮' }];
    const after = endBattleSideTurn(b);
    const logs = after.logs.join('\n');
    expect(logs).toContain('造成 700 傷（兵力 50000→49300）');
    expect(logs).toContain('回兵 500（兵力 49300→49800）');
    expect(after.units.find((u: any) => u.side === 'defender')!.troops).toBe(49800);
  });
  it('出城迎擊靠近埋火球引爆並留下火焰格', () => {
    const b: any = battle();
    const def = b.units.find((u: any) => u.side === 'defender');
    def.x = 6; def.y = 2; def.moved = false; def.acted = false;
    b.activeSide = 'defender';
    b.fortifications = [{ id: 'fb', kind: 'fireball', side: 'attacker', x: 5, y: 3, hp: 1000, maxHp: 1000, builtBy: '諸葛亮' }];
    const after: any = sallyOutUnit(b, def.id);
    expect(after.logs.join()).toContain('埋火球引爆');
    expect(after.units.find((u: any) => u.id === def.id).troops).toBeLessThan(50000);
    expect(after.fireTiles.some((f: any) => f.x === 5 && f.y === 3)).toBe(true);
    expect(after.fortifications[0].hp).toBe(0);
  });
  it('回合結束敵軍相鄰埋火球引爆', () => {
    const b: any = battle();
    b.fortifications = [{ id: 'fb', kind: 'fireball', side: 'attacker', x: 4, y: 3, hp: 1000, maxHp: 1000, builtBy: '諸葛亮' }];
    const after: any = endBattleSideTurn(b);
    expect(after.logs.join()).toContain('埋火球引爆');
    expect(after.fireTiles.length).toBeGreaterThan(0);
  });
  it('熊手是水軍戰法、火攻面板入口與說明寫清楚', () => {
    const b: any = battle();
    const u = { ...b.units[0], unitId: 't1_mengchong' };
    expect(tacticForUnit(u).name).toBe('熊手拉人');
    const board = readSrc('../../components/BattleBoard.tsx');
    const howto = readSrc('../../components/HowToPlayModal.tsx');
    expect(board).toContain("'restrain_morale', 'fire', 'siege_starve'");
    expect(board).toContain('艨艟/樓船/錦帆水軍');
    expect(howto).toContain('諸葛亮智100也能用');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v14');
  });
});
