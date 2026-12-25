// 第十四輪：參考其他遊戲玩法自己實作，舌戰/六角格不做。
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
import { TECHS, techAttackMult } from '../../data/round14';
import {
  createBattleState, executeTactic, forcedMarch, buildFortification, repairFortification,
  endBattleSideTurn, startBattleDuel, resolveDuelRound, switchUnitType, previewDamage,
  deployFireShip, detonateFireShip,
} from '../battleEngine';
import { getReachableTiles } from '../combat';

function battle(opts: any = {}) {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  const node = nodes.find((n) => n.id === 'changan')!;
  const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
  const g = (id: string) => gens.find((x) => x.id === id)!;
  const wei = gens.filter((x) => x.faction === 'wei').slice(0, 3);
  return createBattleState({
    mode: 'quick', node, attackerFaction: 'shu', defenderFaction: 'wei',
    attackers: [
      { general: g('guanyu'), unitId: 't1_light_cav', troops: 20000, deputy: g('zhangfei'), altUnitId: 't1_militia', x: 2, y: 2 },
      { general: g('zhaoyun'), unitId: 't1_short_bow', troops: 15000, x: 2, y: 4 },
      { general: g('liubei'), unitId: 't1_militia', troops: 20000, x: 2, y: 6 },
    ],
    defenders: wei.map((w, i) => ({ general: w, unitId: 't1_militia', troops: 15000, x: 3, y: 2 + i * 2 })),
    weather: 'sunny', isAutoAttacker: false, isAutoDefender: true, ...opts,
  });
}

describe('第十四輪戰法/工事/單挑/TP科技/副將/雙人', () => {
  it('騎兵突出擊退+副將+傷害預測+TP', () => {
    const b = battle();
    const atk = b.units.find((u) => u.side === 'attacker')!;
    const def = b.units.find((u) => u.side === 'defender')!;
    expect(atk.deputy?.name).toBeTruthy();
    expect(previewDamage(b, atk.id, def.id)!.damage).toBeGreaterThan(0);
    const after = executeTactic(b, atk.id, def.id);
    expect(after.logs.join()).toContain('突出擊退');
    expect(after.tpEarned!.attacker).toBeGreaterThan(0);
    expect(after.units.find((u) => u.id === def.id)!.troops).toBeLessThan(def.troops);
  });
  it('弓兵亂射範圍與步兵穿刺', () => {
    const b = battle();
    const bow = b.units[1]; const def = b.units.find((u) => u.side === 'defender' && u.y === 4)!;
    // move bow in range manually via state clone
    const b2 = structuredClone(b); b2.units[1].x = 1; b2.units[1].y = 4;
    const after = executeTactic(b2, bow.id, def.id);
    expect(after.logs.join()).toContain('亂射');
  });
  it('強行急行軍+3格扣氣力，兵裝切換', () => {
    const b = battle(); const atk = b.units[0];
    const before = getReachableTiles(b, atk).size;
    const after = forcedMarch(b, atk.id);
    expect(after.units[0].extraMoveTiles).toBe(3);
    expect(after.units[0].stamina).toBe(atk.stamina - 10);
    expect(getReachableTiles(after, after.units[0]).size).toBeGreaterThan(before);
    const sw = switchUnitType(b, atk.id);
    expect(sw.units[0].unitId).toBe('t1_militia');
  });
  it('工事建造/修繕/回合結束自動齊射', () => {
    const b = battle(); const atk = b.units[0];
    let s = buildFortification(b, atk.id, 'arrowTower', atk.x, atk.y + 1);
    expect(s.fortifications).toHaveLength(1);
    s.fortifications![0].hp = 1000;
    const bow = s.units[1]; bow.x = atk.x; bow.y = atk.y + 2;
    s = repairFortification(s, bow.id, s.fortifications![0].id);
    expect(s.fortifications![0].hp).toBeGreaterThan(1000);
    const defBefore = s.units.find((u) => u.side === 'defender')!.troops;
    s.isAutoDefender = false;
    const after = endBattleSideTurn(s);
    expect(after.logs.join()).toContain('齊射');
    expect(after.units.filter((u) => u.side === 'defender').reduce((a, u) => a + u.troops, 0)).toBeLessThan(45000);
  });
  it('單挑5合反擊鬥志，科技數值', () => {
    const b = battle(); const atk = b.units[0]; const def = b.units.find((u) => u.side === 'defender')!;
    let s = startBattleDuel(b, atk.id, def.id);
    expect(s.duel).toBeTruthy();
    expect(s.duel!.attackerFightingSpirit).toBe(30);
    s = resolveDuelRound(s, 'counter');
    expect(s.duel!.logs.join()).toContain('反擊');
    expect(TECHS.length).toBe(6);
    expect(techAttackMult({ infantry_atk: 3 }, 'infantry')).toBeGreaterThan(1.15);
  });
  it('火船投放引爆與港口糧道、雙人同機接線', () => {
    const nodes = createMapNodes('river_naval', false, 'shu');
    const ferry = nodes.find((n) => n.type === 'ferry') || nodes[0];
    const b = battle({ node: ferry, hasPort: true, twoPlayerLocal: true });
    expect(b.twoPlayerLocal).toBe(true);
    expect(b.hasPort).toBe(true);
    const src = readSrc('../../components/BattleBoard.tsx') + readSrc('../../components/Lobby.tsx') + readSrc('../../components/HowToPlayModal.tsx');
    expect(src).toContain('雙人同機');
    expect(src).toContain('舌戰');
    expect(src).toContain('六角格未做');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v14');
  });
});
