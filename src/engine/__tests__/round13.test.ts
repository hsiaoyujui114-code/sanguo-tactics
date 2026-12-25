// 第十三輪（Alan 2026-12-15）：「但我進攻還是不能進攻五萬人」。
// 卡住原因：開局武將駐在地圖順序第一座我方城（蜀漢漢中 2.3 萬），
// 主城成都沒大將、旁邊全是友城，進攻只能從相鄰邊城出兵。
// 修法：非劇本開局武將駐主城；進攻可從主城經我方城池到邊境敵城；
// 一鍵派兵留守 3 萬。Alan 補充：進攻五萬人、守城也要人，主城提高到 9 萬，
// 一鍵派 6 萬留 3 萬。驗證總派兵 >= 50000、派後剩餘守軍 30000、
// 超限仍擋下、路線中途不穿敵城、遠征不灌圍攻面數。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

import { createInitialGenerals, getCommandCap } from '../../data/generals';
import { createMapNodes } from '../../data/maps';
import { quickEncirclementSides } from '../../utils/ai';
import {
  ATTACK_RESERVE_TROOPS,
  buildDispatchWithReserveAssignments,
  buildFullDispatchAssignments,
  findAttackPath,
  reachableAttackOrigins,
  reachableAttackTargets,
  validateAttackAssignments,
} from '../../utils/attackSetup';
import { ensurePlayerStartingGarrison, garrisonSum } from '../../utils/startingGarrison';
import type { FactionEconomy } from '../../types/game';

const SHU_5 = ['liubei', 'zhugeliang', 'guanyu', 'zhangfei', 'zhaoyun'];

function shuStart() {
  const nodes0 = createMapNodes('standard_3k', false, 'shu');
  const econ = {
    shu: {
      faction: 'shu', name: '蜀漢', isPlayer: true, gold: 1000, food: 1200,
      troopPool: { t1_militia: 40000, t1_light_cav: 15000, t1_short_bow: 15000, t2_heavy_spear: 10000 },
      actionPoints: 3, maxActionPoints: 3, kills: 0, score: 0, eliminated: false,
      inventoryEquipment: [], reputation: 70,
    } as FactionEconomy,
  };
  const starting = ensurePlayerStartingGarrison(nodes0, econ, 'shu');
  const nodes = starting.nodes;
  const pool = starting.economies.shu.troopPool;
  // 比照 App 非劇本開局：我方武將駐主城
  const generals = createInitialGenerals('shu', false, SHU_5).map((g) =>
    g.owned && g.faction === 'shu' ? { ...g, cityId: starting.cityId } : g
  );
  const owned = generals.filter((g) => g.owned && g.faction === 'shu');
  const chengdu = nodes.find((n) => n.id === 'chengdu')!;
  const changan = nodes.find((n) => n.id === 'changan')!;
  return { nodes, pool, generals, owned, chengdu, changan, starting };
}

describe('進攻能派五萬人且守城留人（主城 9 萬派 6 萬留 3 萬）', () => {
  it('蜀漢開局：成都 9 萬、一鍵派兵 60000 >= 50000、城內留守 30000 且驗證通過', () => {
    const { nodes, pool, generals, owned, chengdu, changan } = shuStart();
    expect(garrisonSum(chengdu)).toBe(90000);
    expect(chengdu.defensePreset.maxTroops).toBeGreaterThanOrEqual(90000);
    const assignments = buildDispatchWithReserveAssignments({ origin: chengdu, generals: owned, nodes, troopPool: pool });
    const total = assignments.reduce((s, a) => s + a.troops, 0);
    expect(total).toBeGreaterThanOrEqual(50000);
    expect(total).toBe(60000);
    expect(garrisonSum(chengdu) - total).toBe(ATTACK_RESERVE_TROOPS);
    expect(ATTACK_RESERVE_TROOPS).toBe(30000);
    expect(assignments.length).toBeLessThanOrEqual(5);
    for (const a of assignments) {
      const g = owned.find((x) => x.id === a.generalId)!;
      expect(a.troops).toBeLessThanOrEqual(getCommandCap(g));
    }
    const v = validateAttackAssignments({
      assignments, origin: chengdu, target: changan,
      generals: owned, allGenerals: generals, nodes, troopPool: pool,
    });
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
    expect(v.totalTroops).toBe(60000);
    // 帳本：每兵種派兵不超過城守軍與總兵池，扣完不為負
    for (const [unitId, sum] of Object.entries(v.troopsByUnit)) {
      expect(sum).toBeLessThanOrEqual(chengdu.garrisonTroops[unitId]);
      expect(sum).toBeLessThanOrEqual(pool[unitId]);
    }
  });

  it('手動派 5 萬城內留 4 萬；一鍵派滿（不留守）可派 9 萬', () => {
    const { nodes, pool, owned, chengdu } = shuStart();
    const full = buildFullDispatchAssignments({ origin: chengdu, generals: owned, nodes, troopPool: pool });
    expect(full.reduce((sum, a) => sum + a.troops, 0)).toBe(90000);
    expect(garrisonSum(chengdu) - 50000).toBe(40000);
  });

  it('路線：成都→劍閣→漢中→長安，中途只走我方城；穿敵城的路線不存在', () => {
    const { nodes } = shuStart();
    expect(findAttackPath(nodes, 'chengdu', 'changan', 'shu')).toEqual(['chengdu', 'jiange', 'hanzhong', 'changan']);
    // 成都打襄陽要經漢中（我方）可以；打洛陽中途要穿潼關／宛城（中立）不行
    expect(findAttackPath(nodes, 'chengdu', 'xiangyang', 'shu')).toEqual(['chengdu', 'jiange', 'hanzhong', 'xiangyang']);
    expect(findAttackPath(nodes, 'chengdu', 'luoyang', 'shu')).toBeNull();
    // 出發城不是我方／目標是我方都不行
    expect(findAttackPath(nodes, 'hanzhong', 'chengdu', 'shu')).toBeNull();
  });

  it('點長安時出發城清單含成都且守軍最多排第一；成都可進攻目標含長安', () => {
    const { nodes } = shuStart();
    const origins = reachableAttackOrigins(nodes, 'changan', 'shu');
    expect(origins.map((o) => o.origin.id)).toContain('chengdu');
    expect(origins[0].origin.id).toBe('chengdu');
    expect(origins[0].garrisonTotal).toBe(90000);
    const targets = reachableAttackTargets(nodes, 'chengdu', 'shu');
    expect(targets.map((t) => t.target.id)).toContain('changan');
  });

  it('超限仍擋下並寫原因：派超過城守軍／總池／統兵上限都不行', () => {
    const { nodes, pool, generals, owned, chengdu, changan } = shuStart();
    const v = validateAttackAssignments({
      assignments: [{ generalId: 'guanyu', unitId: 't1_militia', troops: 100000 }],
      origin: chengdu, target: changan, generals: owned, allGenerals: generals, nodes, troopPool: pool,
    });
    expect(v.ok).toBe(false);
    expect(v.errors.join(' ')).toContain('超過成都城內守軍');
    expect(v.errors.join(' ')).toContain('超過總兵池');
    expect(v.errors.join(' ')).toContain('統兵上限');
  });

  it('從成都遠征長安圍攻面數是 1，不因出發城不相鄰多算一面', () => {
    const { nodes } = shuStart();
    expect(quickEncirclementSides(nodes, 'changan', 'shu', 'chengdu')).toBe(1);
    expect(quickEncirclementSides(nodes, 'changan', 'shu', 'hanzhong')).toBe(1);
  });

  it('接線：武將駐主城、距離算糧耗、一鍵派兵留守、剩餘守軍顯示、怎麼玩與離線版本', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain('(!cfg.scenarioId || cfg.quickExperience || !g.cityId)'); // 第十六輪快速體驗也駐主城
    expect(app).toContain('reachableAttackOrigins(nodes, selectedNode.id, playerFaction, borrowFactions)'); // 第十九輪借道
    expect(app).toContain('distance: attackDistance');
    expect(app).toContain('path: attackPath');
    const modal = readSrc('../../components/AttackSetupModal.tsx');
    expect(modal).toContain('一鍵派兵進攻');
    expect(modal).toContain('派兵後');
    expect(modal).toContain('城內剩守軍');
    expect(modal).toContain('buildDispatchWithReserveAssignments');
    const how = readSrc('../../components/HowToPlayModal.tsx');
    expect(how).toContain('留 3 萬守城');
    expect(how).toContain('成都→劍閣→漢中→長安');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v14');
  });
});
