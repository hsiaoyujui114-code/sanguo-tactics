// 第五輪測試：兵力以萬計、頭像＋事蹟全覆蓋、武將調度、高低地形、出城迎擊。
import { describe, expect, it, vi } from 'vitest';
import { GENERAL_SEEDS, createInitialGenerals, getCommandCap, UPGRADE_TASK_THRESHOLDS } from '../../data/generals';
import { GENERAL_DEEDS, getGeneralDeed } from '../../data/deeds';
import { createMapNodes } from '../../data/maps';
import { FACTION_AVATAR_COLORS } from '../../components/GeneralAvatar';
import { formatTroops, formatTroopsWithUnit, TROOP_SCALE } from '../../utils/format';
import { findCityPath, generalMarchBlockReason, settleTransfers, transferTurns } from '../../utils/transfer';
import { createBattleState, generateBattleElevation, sallyOutUnit, trySallyOut } from '../battleEngine';
import { calculatePhysicalDamage } from '../combat';
import type { General, MapNode } from '../../types/game';

describe('兵力以萬計', () => {
  it('換算倍率是 10（原本 2,000 兵＝現在 20,000 兵＝2萬）', () => {
    expect(TROOP_SCALE).toBe(10);
    expect(formatTroops(20000)).toBe('2萬');
    expect(formatTroops(23000)).toBe('2.3萬');
    expect(formatTroops(5000)).toBe('0.5萬');
    expect(formatTroopsWithUnit(20000)).toBe('2萬兵');
  });
  it('名城守軍總數已是萬級（洛陽 5.2萬）', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const luoyang = nodes.find((n) => n.id === 'luoyang')!;
    const total = Object.values(luoyang.garrisonTroops).reduce((s, v) => s + v, 0);
    expect(total).toBe(52000);
    expect(formatTroops(total)).toBe('5.2萬');
  });
  it('統兵上限與殲敵門檻跟著 ×10', () => {
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    expect(getCommandCap(gens.find((g) => g.id === 'liubei')!)).toBeGreaterThanOrEqual(30000);
    expect(UPGRADE_TASK_THRESHOLDS.kills).toBe(50000);
  });
});

describe('頭像與事蹟', () => {
  it('92 位武將都有事蹟，不留空', () => {
    expect(GENERAL_SEEDS.length).toBe(92);
    for (const seed of GENERAL_SEEDS) {
      expect(getGeneralDeed(seed.id).length).toBeGreaterThan(5);
    }
    expect(Object.keys(GENERAL_DEEDS).length).toBe(92);
  });
  it('五個勢力都有頭像配色', () => {
    for (const f of ['wei', 'shu', 'wu', 'qun', 'nanman']) {
      expect(FACTION_AVATAR_COLORS[f]).toBeDefined();
    }
  });
  it('名將事蹟寫的是真實戰役', () => {
    expect(getGeneralDeed('guanyu')).toContain('過五關斬六將');
    expect(getGeneralDeed('zhugeliang')).toContain('空城計');
    expect(getGeneralDeed('zhaoyun')).toContain('長坂坡');
  });
});

describe('武將調度', () => {
  it('長安→許昌有路：長安→潼關→洛陽→許昌，3 回合', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const path = findCityPath(nodes, 'changan', 'xuchang');
    expect(path).toEqual(['changan', 'tongguan', 'luoyang', 'xuchang']);
    expect(transferTurns(path!)).toBe(3);
  });
  it('行軍中的武將不能從別處出兵', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const zhuge = { ...gens.find((g) => g.id === 'zhugeliang')!, cityId: 'changan' } as General;
    const marching = {
      ...zhuge,
      transfer: { fromCityId: 'changan', toCityId: 'xuchang', path: ['changan', 'tongguan', 'luoyang', 'xuchang'], arriveTurn: 5 },
    } as General;
    expect(generalMarchBlockReason(marching, 'changan', nodes, 2, Date.now(), 'quick')).toContain('行軍中');
    // 在長安的諸葛亮不能從漢中出兵
    expect(generalMarchBlockReason(zhuge, 'hanzhong', nodes, 1, Date.now(), 'quick')).toContain('長安');
    // 在長安、從長安出兵就可以
    expect(generalMarchBlockReason(zhuge, 'changan', nodes, 1, Date.now(), 'quick')).toBeNull();
  });
  it('回合數到了就抵達，隨行兵力跟著到', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const g = {
      ...gens.find((g) => g.id === 'zhugeliang')!,
      cityId: 'changan',
      transfer: {
        fromCityId: 'changan',
        toCityId: 'xuchang',
        path: ['changan', 'tongguan', 'luoyang', 'xuchang'],
        arriveTurn: 4,
        unitId: 't1_militia',
        troops: 20000,
      },
    } as General;
    const early = settleTransfers([g], 3, Date.now(), 'quick');
    expect(early.arrived).toHaveLength(0);
    expect(early.generals[0].cityId).toBe('changan');
    const done = settleTransfers([g], 4, Date.now(), 'quick');
    expect(done.arrived).toHaveLength(1);
    expect(done.generals[0].cityId).toBe('xuchang');
    expect(done.generals[0].transfer).toBeNull();
    expect(done.arrived[0].troops).toBe(20000);
    expect(nodes.length).toBeGreaterThan(0);
  });
});

describe('高低地形', () => {
  function makeSiege() {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const node = nodes.find((n) => n.id === 'luoyang') ?? nodes[0];
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    return createBattleState({
      mode: 'quick',
      node,
      attackerFaction: 'shu',
      defenderFaction: 'wei',
      attackers: [{ general: gens.find((g) => g.id === 'liubei')!, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
      defenders: [{ general: gens.find((g) => g.id === 'caocao')!, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
      weather: 'sunny',
      isAutoAttacker: true,
      isAutoDefender: true,
    });
  }
  it('高度表與地形對齊、山地一定是高地、同一戰場高度固定', () => {
    const s1 = makeSiege();
    const s2 = makeSiege();
    expect(s1.elevation.length).toBe(s1.gridSize);
    expect(s1.elevation[0].length).toBe(s1.gridSize);
    expect(s1.elevation).toEqual(s2.elevation);
    for (let y = 0; y < s1.gridSize; y++) {
      for (let x = 0; x < s1.gridSize; x++) {
        if (s1.terrain[y][x] === 'mountain') expect(s1.elevation[y][x]).toBe(2);
        expect(s1.elevation[y][x]).toBeGreaterThanOrEqual(0);
        expect(s1.elevation[y][x]).toBeLessThanOrEqual(2);
      }
    }
  });
  it('高打低傷害比較高', () => {
    // 固定隨機值避免暴擊（10%）讓高低地比較偶爾反轉（原測試 flaky）
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const state = makeSiege();
    const atk = state.units.find((u) => u.side === 'attacker')!;
    const def = state.units.find((u) => u.side === 'defender')!;
    const high = { ...state, elevation: state.elevation.map((row) => [...row]) };
    high.elevation[atk.y][atk.x] = 2;
    high.elevation[def.y][def.x] = 0;
    const low = { ...state, elevation: state.elevation.map((row) => [...row]) };
    low.elevation[atk.y][atk.x] = 0;
    low.elevation[def.y][def.x] = 2;
    const highDmg = calculatePhysicalDamage(high, atk, def).damage;
    const lowDmg = calculatePhysicalDamage(low, atk, def).damage;
    rnd.mockRestore();
    expect(highDmg).toBeGreaterThan(lowDmg);
  });
  it('generateBattleElevation 單獨可用', () => {
    const terrain = [['plain', 'mountain'], ['water', 'forest']] as never;
    const elev = generateBattleElevation(2 as never, terrain as never);
    expect(elev[0][1]).toBe(2);
    expect(elev[1][0]).toBe(0);
  });
});

describe('出城迎擊', () => {
  function makeSiegeWithWallDefender() {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const node = nodes.find((n) => n.id === 'luoyang') ?? nodes[0];
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const state = createBattleState({
      mode: 'quick',
      node,
      attackerFaction: 'shu',
      defenderFaction: 'wei',
      attackers: [{ general: gens.find((g) => g.id === 'liubei')!, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
      defenders: [{ general: gens.find((g) => g.id === 'caocao')!, unitId: 't1_militia', troops: 20000, formation: 'yulin' }],
      weather: 'sunny',
      isAutoAttacker: false,
      isAutoDefender: true,
    });
    // 守軍放到城牆後、攻方逼近城牆
    const wallCol = state.gridSize - 4;
    const def = state.units.find((u) => u.side === 'defender')!;
    const atk = state.units.find((u) => u.side === 'attacker')!;
    def.x = wallCol + 1;
    def.y = 5;
    atk.x = wallCol - 2;
    atk.y = 5;
    return { state, wallCol, def, atk };
  }
  it('守軍可以從城牆後衝到城外一格', () => {
    const { state, wallCol, def } = makeSiegeWithWallDefender();
    const next = sallyOutUnit(state, def.id);
    const moved = next.units.find((u) => u.id === def.id)!;
    expect(moved.x).toBe(wallCol - 1);
    expect(moved.moved).toBe(true);
    expect(next.logs.some((l) => l.includes('出城迎擊'))).toBe(true);
  });
  it('已經在城外的守軍不用再出城', () => {
    const { state, wallCol, def } = makeSiegeWithWallDefender();
    const out = { ...state, units: state.units.map((u) => (u.id === def.id ? { ...u, x: wallCol - 1 } : u)) };
    expect(sallyOutUnit(out, def.id)).toBe(out);
  });
  it('AI 守軍在攻方逼近、兵力足夠時會集體出城', () => {
    const { state } = makeSiegeWithWallDefender();
    const next = trySallyOut({ ...state, activeSide: 'defender', defenderAiPolicy: 'aggressive' });
    expect(next.sallyUsed).toBe(true);
    expect(next.units.find((u) => u.side === 'defender')!.x).toBe(state.gridSize - 5);
  });
});

describe('城池指標（StrategicMap 用得到的資料）', () => {
  it('每座城都能算出守軍總數與駐守武將', () => {
    const nodes: MapNode[] = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const withCity = gens.map((g) => ({ ...g, cityId: nodes.find((n) => n.owner === g.faction)?.id ?? null }));
    // 蜀漢第一座城（漢中）一定有武將駐守
    const firstShuCity = nodes.find((n) => n.owner === 'shu')!;
    const stationed = withCity.filter((g) => g.cityId === firstShuCity.id);
    expect(stationed.length).toBeGreaterThan(0);
    // 成都守軍總數是萬級
    const chengdu = nodes.find((n) => n.id === 'chengdu')!;
    const total = Object.values(chengdu.garrisonTroops).reduce((s, v) => s + v, 0);
    expect(total).toBeGreaterThanOrEqual(10000);
    expect(formatTroops(total)).toMatch(/萬$/);
  });
});
