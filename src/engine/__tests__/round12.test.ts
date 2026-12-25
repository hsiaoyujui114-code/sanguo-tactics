// 開局兵力保證（Alan 2026-12-15）：我方至少一城守軍超過五萬。
// 涵蓋快速遊戲各勢力×各圖、大亂鬥（含南蠻）、歷史戰役×各勢力、
// 帳本一致（總兵池涵蓋主城各兵種）、本來就超過五萬不亂加、群雄零城給主城。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');
import { createMapNodes } from '../../data/maps';
import { SCENARIOS } from '../../data/round7';
import { applyScenario } from '../../utils/round7';
import {
  PLAYER_STARTING_GARRISON_TARGET,
  ensurePlayerStartingGarrison,
  garrisonSum,
} from '../../utils/startingGarrison';
import type { FactionEconomy, FactionId, QuickMapPreset } from '../../types/game';

const PRESETS: QuickMapPreset[] = ['standard_3k', 'river_naval', 'mountain_pass', 'full_13_provinces'];
const QUICK_FACTIONS: FactionId[] = ['wei', 'shu', 'wu', 'qun'];
const BR_FACTIONS: FactionId[] = ['wei', 'shu', 'wu', 'qun', 'nanman'];

// 與 App handleStartGame 相同的開局兵池
function makeEconomies(factions: FactionId[]): Record<string, FactionEconomy> {
  const econ: Record<string, FactionEconomy> = {};
  for (const f of factions) {
    econ[f] = {
      faction: f,
      name: f,
      isPlayer: false,
      gold: 1000,
      food: 1200,
      troopPool: { t1_militia: 40000, t1_light_cav: 15000, t1_short_bow: 15000, t2_heavy_spear: 10000 },
      actionPoints: 3,
      maxActionPoints: 3,
      kills: 0,
      score: 0,
      eliminated: false,
      inventoryEquipment: [],
      reputation: 70,
    } as FactionEconomy;
  }
  return econ;
}

function expectGuarantee(
  nodes: ReturnType<typeof createMapNodes>,
  economies: Record<string, FactionEconomy>,
  faction: FactionId,
) {
  const result = ensurePlayerStartingGarrison(nodes, economies, faction);
  const mine = result.nodes.filter((n) => n.owner === faction);
  expect(mine.length).toBeGreaterThan(0);
  const best = Math.max(...mine.map(garrisonSum));
  expect(best).toBeGreaterThan(50000);
  const main = result.nodes.find((n) => n.id === result.cityId)!;
  expect(main.owner).toBe(faction);
  expect(garrisonSum(main)).toBe(result.garrisonTotal);
  expect(result.garrisonTotal).toBeGreaterThan(50000);
  // 帳本一致：總兵池每一兵種至少涵蓋主城該兵種守軍，進攻上限派得滿
  const pool = result.economies[faction].troopPool;
  for (const [unitId, count] of Object.entries(main.garrisonTroops)) {
    expect(pool[unitId] || 0).toBeGreaterThanOrEqual(count);
  }
  // 守城出戰上限容得下整座城守軍
  expect(main.defensePreset.maxTroops).toBeGreaterThanOrEqual(garrisonSum(main));
  return result;
}

describe('開局我方至少一城超過五萬', () => {
  it('目標是 90000（派 6 萬進攻、留 3 萬守城）', () => {
    expect(PLAYER_STARTING_GARRISON_TARGET).toBe(90000);
  });

  it('快速遊戲：各勢力 × 各地圖都成立', () => {
    for (const preset of PRESETS) {
      for (const faction of QUICK_FACTIONS) {
        const nodes = createMapNodes(preset, false, faction);
        expectGuarantee(nodes, makeEconomies(QUICK_FACTIONS), faction);
      }
    }
  });

  it('大亂鬥：各勢力（含南蠻）× 各地圖都成立', () => {
    for (const preset of PRESETS) {
      for (const faction of BR_FACTIONS) {
        const nodes = createMapNodes(preset, true, faction);
        expectGuarantee(nodes, makeEconomies(BR_FACTIONS), faction);
      }
    }
  });

  it('歷史戰役（劇情模式同一條開局路徑）：8 場 × 各勢力都成立', () => {
    for (const scenario of SCENARIOS) {
      for (const faction of QUICK_FACTIONS) {
        const nodes = createMapNodes(scenario.mapPreset, false, faction);
        const applied = applyScenario(nodes, [], makeEconomies(QUICK_FACTIONS), scenario.id, faction);
        expectGuarantee(applied.nodes, applied.economies, faction);
      }
    }
  });

  it('蜀漢標準圖：成都 4 萬補到 9 萬，補的兵同兵種進總兵池', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const econ = makeEconomies(QUICK_FACTIONS);
    const result = ensurePlayerStartingGarrison(nodes, econ, 'shu');
    expect(result.cityId).toBe('chengdu');
    expect(result.garrisonTotal).toBe(90000);
    expect(result.addedTroops).toBe(50000);
    expect(result.grantedCity).toBe(false);
    const poolBefore = Object.values(econ.shu.troopPool).reduce((s, c) => s + c, 0);
    const poolAfter = Object.values(result.economies.shu.troopPool).reduce((s, c) => s + c, 0);
    // 池增量 = 補兵 50000 + 強弩兵池補到涵蓋城內（原本池 0）
    expect(poolAfter - poolBefore).toBeGreaterThanOrEqual(50000);
    // AI 勢力不跟著調
    expect(result.economies.wei.troopPool).toEqual(econ.wei.troopPool);
    const weiBest = Math.max(
      ...result.nodes.filter((n) => n.owner === 'wei').map(garrisonSum),
    );
    expect(weiBest).toBe(40000);
    // 不改輸入物件
    expect(garrisonSum(nodes.find((n) => n.id === 'chengdu')!)).toBe(40000);
  });

  it('劇本主城 7.28 萬也補到 9 萬（派五萬後還留得下守軍）', () => {
    const nodes = createMapNodes('standard_3k', false, 'qun');
    const applied = applyScenario(nodes, [], makeEconomies(QUICK_FACTIONS), 'dongzhuo', 'qun');
    const result = ensurePlayerStartingGarrison(applied.nodes, applied.economies, 'qun');
    expect(result.cityId).toBe('luoyang');
    expect(result.garrisonTotal).toBe(90000);
    expect(result.addedTroops).toBe(17200);
    expect(result.nodes.find((n) => n.id === 'luoyang')!.defensePreset.maxTroops).toBeGreaterThanOrEqual(90000);
  });

  it('群雄快速遊戲原本零城：給中立中型城襄陽當主城並補到 9 萬', () => {
    for (const preset of ['standard_3k', 'river_naval', 'mountain_pass'] as QuickMapPreset[]) {
      const nodes = createMapNodes(preset, false, 'qun');
      expect(nodes.some((n) => n.owner === 'qun')).toBe(false);
      const result = ensurePlayerStartingGarrison(nodes, makeEconomies(QUICK_FACTIONS), 'qun');
      expect(result.grantedCity).toBe(true);
      expect(result.cityId).toBe('xiangyang');
      expect(result.garrisonTotal).toBe(90000);
    }
  });

  it('App 開局有接線、怎麼玩有寫、離線版本已 bump', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain('ensurePlayerStartingGarrison(finalNodes, finalEcon, cfg.playerFaction)');
    const howto = readSrc('../../components/HowToPlayModal.tsx');
    expect(howto).toContain('9 萬');
    const sw = readSrc('../../../public/sw.js');
    expect(sw).toContain('sanguo-offline-v14');
  });
});
