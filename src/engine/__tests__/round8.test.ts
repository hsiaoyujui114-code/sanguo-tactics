// 第八輪回歸測試：2026-12-12 線上實測 13 問題＋4 入口＋人物圖片。
// 嚴重問題 1（行軍武將鎖死整隊）、2（守城可操控敵軍）必須有覆蓋。
import { describe, expect, it, vi } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';
import {
  attackGateOrWall,
  castBattleStratagem,
  createBattleState,
  runAiBattleTurn,
  trySallyOut,
} from '../battleEngine';
import { calculatePhysicalDamage } from '../combat';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import { PORTRAIT_GENERAL_IDS, hasPortrait, portraitUrl } from '../../data/portraits';
import { applyScenario } from '../../utils/round7';
import { loadStats, recordBattleResult } from '../../utils/stats';
import { generalMarchBlockReason } from '../../utils/transfer';
import type { BattleState } from '../../types/game';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

function makeBattle(opts?: {
  isAutoAttacker?: boolean;
  isAutoDefender?: boolean;
  atkTroops?: number;
  defTroops?: number;
}): BattleState {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  const node = nodes.find((n) => n.id === 'xiangyang') ?? nodes[0];
  const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
  return createBattleState({
    mode: 'quick',
    node,
    attackerFaction: 'wu',
    defenderFaction: 'shu',
    attackers: [{ general: gens.find((g) => g.id === 'sunce')!, unitId: 't1_militia', troops: opts?.atkTroops ?? 9000, formation: 'yulin' }],
    defenders: [{ general: gens.find((g) => g.id === 'liubei')!, unitId: 't1_militia', troops: opts?.defTroops ?? 2400, formation: 'yulin' }],
    weather: 'sunny',
    isAutoAttacker: opts?.isAutoAttacker ?? true,
    isAutoDefender: opts?.isAutoDefender ?? false,
  });
}

describe('嚴重問題 1：行軍中武將不鎖死整隊', () => {
  it('行軍中武將有明確阻擋原因，在城武將無', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei']);
    const zhang = gens.find((g) => g.id === 'zhangfei')!;
    const liu = gens.find((g) => g.id === 'liubei')!;
    const marching = {
      ...zhang,
      transfer: { fromCityId: 'hanzhong', toCityId: 'chengdu', path: ['hanzhong', 'jiange', 'chengdu'], arriveTurn: 3 },
    };
    expect(generalMarchBlockReason(marching as never, 'hanzhong', nodes, 1, Date.now(), 'quick')).toContain('行軍');
    expect(generalMarchBlockReason({ ...liu, cityId: 'hanzhong' } as never, 'hanzhong', nodes, 1, Date.now(), 'quick')).toBeNull();
  });

  it('App 出征介面：被擋武將自動不勾、出征時剔除不擋整隊、調將時取消勾選', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain('const checked = marchGenIds.includes(g.id) && !blocked');
    expect(app).toContain('已自動取消勾選，其餘武將照常出征');
    expect(app).toContain('setMarchGenIds((prev) => prev.filter((id) => id !== gen.id))');
    expect(app).not.toContain('checked={checked}\n                                      disabled={blocked}\n                                      onChange={(e) => {\n                                        if (e.target.checked) {\n                                          setMarchGenIds((prev) =>\n                                            prev.length >= 5 ? prev : [...prev, g.id]\n                                          );\n                                        } else {\n                                          setMarchGenIds((prev) => prev.filter((id) => id !== g.id));\n                                        }\n                                      }}\n                                    />\n                                    {g.name}（Lv.{g.level} 體{g.stamina}）\n                                    {blocked ? \'（不在此城）\' : \'\'}');
  });
});

describe('嚴重問題 2：守城不能操控敵軍', () => {
  it('玩家守城時預選本方守軍，不是敵方攻軍', () => {
    const state = makeBattle({ isAutoAttacker: true, isAutoDefender: false });
    const selected = state.units.find((u) => u.id === state.selectedUnitId);
    expect(selected?.side).toBe('defender');
  });

  it('敵軍攻方第一回合由 AI 打完，交回玩家守方回合', () => {
    const state = makeBattle({ isAutoAttacker: true, isAutoDefender: false });
    const after = runAiBattleTurn(state);
    expect(after.finished || after.activeSide === 'defender').toBe(true);
  });

  it('BattleBoard 所有下令都要求玩家方', () => {
    const board = readSrc('../../components/BattleBoard.tsx');
    expect(board).toContain("const playerSide: 'attacker' | 'defender'");
    expect(board).toContain('occupant.side !== playerSide');
    expect(board).toContain('selectedUnit.side !== playerSide');
    expect(board).toContain('不能下令給敵軍');
  });
});

describe('傷害合理化', () => {
  it('普通攻擊一擊不打殘：9000 攻 2400，傷害 ≤840（35%）', () => {
    const state = makeBattle({});
    const atk = state.units.find((u) => u.side === 'attacker')!;
    const def = state.units.find((u) => u.side === 'defender')!;
    for (let i = 0; i < 20; i++) {
      const { damage } = calculatePhysicalDamage(state, atk, def);
      expect(damage).toBeLessThanOrEqual(840);
      expect(def.troops - damage).toBeGreaterThanOrEqual(1560);
    }
  });

  it('水攻計謀不破萬且不超過目標 40%', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const node = nodes.find((n) => n.id === 'xiangyang') ?? nodes[0];
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const state = createBattleState({
      mode: 'quick',
      node,
      attackerFaction: 'shu',
      defenderFaction: 'wei',
      attackers: [{ general: gens.find((g) => g.id === 'zhugeliang')!, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
      defenders: [{ general: gens.find((g) => g.id === 'caocao')!, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
      weather: 'sunny',
      isAutoAttacker: false,
      isAutoDefender: true,
    });
    const caster = state.units.find((u) => u.side === 'attacker')!;
    const target = state.units.find((u) => u.side === 'defender')!;
    const next = castBattleStratagem(state, caster.id, 'water_attack', target.id);
    const hurt = next.units.find((u) => u.id === target.id)!;
    const dealt = 20000 - hurt.troops;
    expect(dealt).toBeLessThanOrEqual(6500);
    expect(dealt).toBeLessThanOrEqual(8000);
  });
});

describe('城門城牆連動', () => {
  it('打城門同時傷城牆', () => {
    const state = makeBattle({ isAutoAttacker: false, isAutoDefender: true, atkTroops: 20000, defTroops: 5000 });
    const atk = state.units.find((u) => u.side === 'attacker')!;
    atk.x = state.gridSize - 5;
    const gateBefore = state.gateHp;
    const wallBefore = state.wallHp;
    const next = attackGateOrWall(state, atk.id);
    expect(next.gateHp).toBeLessThan(gateBefore);
    expect(next.wallHp).toBeLessThan(wallBefore);
  });
});

describe('演義戰法入口與出城迎擊', () => {
  it('圍城斷糧／掘地道在攻城戰可施放並生效', () => {
    const state = makeBattle({ isAutoAttacker: false, isAutoDefender: true, atkTroops: 20000, defTroops: 20000 });
    const atk = state.units.find((u) => u.side === 'attacker')!;
    const defBefore = state.units.find((u) => u.side === 'defender')!;
    const starved = castBattleStratagem(state, atk.id, 'siege_starve', atk.id);
    const defAfter = starved.units.find((u) => u.side === 'defender')!;
    expect(defAfter.morale).toBeLessThan(defBefore.morale);
    const gateBefore = state.gateHp;
    const tunneled = castBattleStratagem(state, atk.id, 'tunnel', atk.id);
    expect(tunneled.gateHp).toBeLessThan(gateBefore);
    expect(tunneled.wallHp).toBeLessThan(state.wallHp);
  });

  it('守軍 AI 會出城迎擊接近城牆的攻軍', () => {
    const state = makeBattle({ isAutoAttacker: false, isAutoDefender: true, atkTroops: 10000, defTroops: 10000 });
    const atk = state.units.find((u) => u.side === 'attacker')!;
    const def = state.units.find((u) => u.side === 'defender')!;
    atk.x = state.gridSize - 6; // wallCol-2，接近城牆
    const defXBefore = def.x;
    const next = trySallyOut(state);
    const defAfter = next.units.find((u) => u.id === def.id)!;
    expect(defAfter.x).toBeLessThan(defXBefore);
  });
});

describe('赤壁劇本一致性', () => {
  it('玩家選蜀：目標不含盟友吳的赤壁，諸葛亮不在吳城', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const economies = {
      shu: { faction: 'shu', gold: 1000, food: 1200, troopPool: {}, actionPoints: 3, maxActionPoints: 3, reputation: 70, kills: 0 },
      wu: { faction: 'wu', gold: 1000, food: 1200, troopPool: {}, actionPoints: 3, maxActionPoints: 3, reputation: 70, kills: 0 },
      wei: { faction: 'wei', gold: 1000, food: 1200, troopPool: {}, actionPoints: 3, maxActionPoints: 3, reputation: 70, kills: 0 },
    } as never;
    const applied = applyScenario(nodes, gens, economies, 'chibi', 'shu');
    expect(applied.targetCityIds).not.toContain('chibi');
    expect(applied.targetCityIds).toContain('xiangyang');
    expect(applied.objective).toContain('盟友吳');
    const zhuge = applied.generals.find((g) => g.id === 'zhugeliang')!;
    const zhugeCity = applied.nodes.find((n) => n.id === zhuge.cityId);
    expect(zhugeCity?.owner).toBe('shu');
    // 一將一地：防禦預案不再指向別城武將
    for (const n of applied.nodes) {
      for (const gid of n.defensePreset.generalIds) {
        expect(applied.generals.find((g) => g.id === gid)?.cityId).toBe(n.id);
      }
    }
  });
});

describe('戰績每場累計', () => {
  it('recordBattleResult 立刻累計勝敗殲敵攻城單挑', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    const s1 = recordBattleResult({ won: true, draw: false, kills: 23000, siegeWon: true, duelsWon: 1 });
    expect(s1.battlesPlayed).toBe(1);
    expect(s1.battleWins).toBe(1);
    expect(s1.totalKills).toBe(23000);
    expect(s1.totalSiegesWon).toBe(1);
    expect(s1.totalDuelsWon).toBe(1);
    const s2 = recordBattleResult({ won: false, draw: false, kills: 1000, siegeWon: false, duelsWon: 0 });
    expect(s2.battlesPlayed).toBe(2);
    expect(s2.battleLosses).toBe(1);
    expect(loadStats().battlesPlayed).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe('人物圖片', () => {
  it('74 位有圖、18 位無圖保留 SVG，圖片以 data URL 內嵌', () => {
    expect(PORTRAIT_GENERAL_IDS.size).toBe(74);
    expect(hasPortrait('liubei')).toBe(true);
    for (const id of ['lejin', 'lidian', 'chengyu', 'haozhao', 'manchong', 'huangyueying', 'lingtong', 'xusheng', 'chengpu', 'handang', 'zhuhuan', 'huaxiong', 'gaoshun', 'jiling', 'zhurong', 'mengyou', 'wutugu', 'xuyou']) {
      expect(hasPortrait(id)).toBe(false);
    }
    expect(portraitUrl('liubei')).toMatch(/^data:image\/jpeg;base64,/);
    expect(portraitUrl('liubei').length).toBeGreaterThan(1000);
    expect(portraitUrl('lejin')).toBe('');
  });
});

describe('大亂鬥資源與在線人數', () => {
  it('產出係數 0.025、本機 AI 房間顯示人數構成', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain('n.taxGold * 0.025');
    expect(app).not.toContain('n.taxGold * 0.4');
    expect(app).toContain('本機 AI 房間：真人 1 人');
  });
});
