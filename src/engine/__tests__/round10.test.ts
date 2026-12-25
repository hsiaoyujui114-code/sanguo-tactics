// 第十輪回歸測試：全體攻擊＋部分攻擊＋進攻選擇流程＋怎麼玩介紹。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import { HOW_TO_PLAY_SECTIONS } from '../../components/HowToPlayModal';
import { TUTORIAL_STEPS } from '../../components/TutorialModal';
import { validateAttackAssignments } from '../../utils/attackSetup';
import {
  createBattleState,
  executeAllOutAttack,
  executePartialAttack,
  previewAllOutAttack,
  previewPartialAttack,
  runAiBattleTurn,
} from '../battleEngine';
import type { BattleState } from '../../types/game';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

function makeBattle(): BattleState {
  const nodes = createMapNodes('standard_3k', true, 'shu');
  const node = nodes.find((n) => n.id === 'changan') ?? nodes[0];
  const gens = createInitialGenerals('shu', false, [
    'liubei',
    'guanyu',
    'zhangfei',
    'zhaoyun',
    'zhugeliang',
  ]);
  const byId = (id: string) => gens.find((g) => g.id === id)!;
  return createBattleState({
    mode: 'quick',
    node: { ...node, owner: 'wei' },
    attackerFaction: 'shu',
    defenderFaction: 'wei',
    attackers: [
      { general: byId('liubei'), unitId: 't1_militia', troops: 8000, formation: 'fengshi' },
      { general: byId('guanyu'), unitId: 't1_light_cav', troops: 6000, formation: 'fengshi' },
      { general: byId('zhangfei'), unitId: 't1_short_bow', troops: 5000, formation: 'fengshi' },
    ],
    defenders: [
      { general: byId('zhaoyun'), unitId: 't1_militia', troops: 7000, formation: 'fangyuan' },
      { general: byId('zhugeliang'), unitId: 't1_militia', troops: 6000, formation: 'fangyuan' },
    ],
    weather: 'sunny',
    isAutoAttacker: false,
    isAutoDefender: true,
    originNodeId: 'hanzhong',
  });
}

describe('全體攻擊：預覽與判定', () => {
  it('預覽列參戰人物、攻擊力、防禦力、陣剋優勢、預估傷害', () => {
    const battle = makeBattle();
    const preview = previewAllOutAttack(battle, 'attacker');
    expect(preview.canUse).toBe(true);
    expect(preview.participants.map((p) => p.generalName)).toEqual(['劉備', '關羽', '張飛']);
    expect(preview.participants.every((p) => p.attackPoints > 0 && p.wu > 0 && p.tong > 0)).toBe(true);
    expect(preview.attackScore).toBeGreaterThan(0);
    expect(preview.defenseScore).toBeGreaterThan(0);
    // 鋒矢剋方圓：陣剋優勢、倍率 > 1
    expect(preview.formationLabel).toBe('優勢');
    expect(preview.formationMult).toBeGreaterThan(1);
    expect(preview.targets).toHaveLength(2);
    expect(preview.estimatedTotalDamage).toBeGreaterThan(0);
    for (const t of preview.targets) {
      expect(t.estimatedDamage).toBeLessThanOrEqual(Math.floor(t.troops * 0.25));
      expect(t.estimatedDamage).toBeLessThan(t.troops);
    }
    expect(preview.formulaLines.join('')).toContain('攻擊點');
    expect(preview.formulaLines.join('')).toContain('冷卻 3 回合');
  });

  it('施放：逐敵傷害、反擊、耗體士氣、已行動、冷卻 3 回合、攻城傷門牆', () => {
    const battle = makeBattle();
    const gateBefore = battle.gateHp;
    const next = executeAllOutAttack(battle, 'attacker');
    const atk = next.units.filter((u) => u.side === 'attacker');
    const def = next.units.filter((u) => u.side === 'defender');
    expect(def.every((u) => u.troops < u.maxTroops && u.troops > 0)).toBe(true);
    expect(atk.every((u) => u.acted && u.moved)).toBe(true);
    expect(atk[0].stamina).toBe(battle.units[0].stamina - 12);
    expect(next.gateHp).toBeLessThan(gateBefore);
    expect(next.logs.join('\n')).toContain('全體攻擊');
    expect(next.logs.join('\n')).toContain('反擊');
    // 冷卻中不能再用（同一回合與下 2 回合）
    expect(previewAllOutAttack(next, 'attacker').canUse).toBe(false);
    const later = { ...next, turn: next.turn + 3, activeSide: 'attacker' as const };
    later.units = later.units.map((u) => ({ ...u, acted: false, moved: false }));
    expect(previewAllOutAttack(later, 'attacker').canUse).toBe(true);
  });

  it('不是我方回合／只有 1 將不能全體攻擊', () => {
    const battle = makeBattle();
    expect(previewAllOutAttack(battle, 'defender').canUse).toBe(false);
    const solo = {
      ...battle,
      units: battle.units.map((u, i) => (u.side === 'attacker' && i > 0 ? { ...u, acted: true } : u)),
    };
    const preview = previewAllOutAttack(solo, 'attacker');
    expect(preview.canUse).toBe(false);
    expect(preview.reasons.join('')).toContain('至少 2 位');
    expect(preview.excluded.length).toBeGreaterThan(0);
  });
});

describe('部分攻擊：勾選合擊', () => {
  it('勾 2 將施放：未參戰還能行動、耗體較少、單隊上限 20%、每回合限 1 次', () => {
    const battle = makeBattle();
    const ids = battle.units.filter((u) => u.side === 'attacker').slice(0, 2).map((u) => u.id);
    const preview = previewPartialAttack(battle, 'attacker', ids);
    expect(preview.canUse).toBe(true);
    expect(preview.participants).toHaveLength(2);
    for (const t of preview.targets) {
      expect(t.estimatedDamage).toBeLessThanOrEqual(Math.floor(t.troops * 0.2));
    }
    const next = executePartialAttack(battle, 'attacker', ids);
    const atk = next.units.filter((u) => u.side === 'attacker');
    expect(atk[0].acted).toBe(true);
    expect(atk[1].acted).toBe(true);
    expect(atk[2].acted).toBe(false); // 張飛未參戰還能行動
    expect(atk[0].stamina).toBe(battle.units[0].stamina - 8);
    expect(next.logs.join('\n')).toContain('部分攻擊');
    expect(next.logs.join('\n')).toContain('未參戰武將還能行動');
    // 本回合不能再用部分攻擊，下回合可以
    expect(previewPartialAttack(next, 'attacker', [atk[2].id, atk[0].id]).canUse).toBe(false);
  });

  it('勾滿全部／只勾 1 位不能部分攻擊，原因寫清楚', () => {
    const battle = makeBattle();
    const allIds = battle.units.filter((u) => u.side === 'attacker').map((u) => u.id);
    const full = previewPartialAttack(battle, 'attacker', allIds);
    expect(full.canUse).toBe(false);
    expect(full.reasons.join('')).toContain('全體攻擊');
    const one = previewPartialAttack(battle, 'attacker', [allIds[0]]);
    expect(one.canUse).toBe(false);
    expect(one.reasons.join('')).toContain('至少 2 位');
  });

  it('AI 敵方也會合擊（第 2 回合起、攻擊不輸防禦時）', () => {
    const battle = makeBattle();
    const aiTurn: BattleState = {
      ...battle,
      turn: 2,
      activeSide: 'defender',
      isAutoDefender: true,
      isAutoAttacker: false,
      units: battle.units.map((u) =>
        u.side === 'defender'
          ? { ...u, troops: 20000, maxTroops: 20000, acted: false, moved: false }
          : { ...u, troops: 3000, maxTroops: 3000 }
      ),
    };
    const next = runAiBattleTurn(aiTurn);
    expect(next.logs.join('\n')).toMatch(/AI (全體|部分)攻擊/);
  });
});

describe('進攻選擇流程：逐將選兵種兵力', () => {
  function setup() {
    const nodes = createMapNodes('standard_3k', true, 'shu');
    const origin = {
      ...(nodes.find((n) => n.id === 'hanzhong') ?? nodes[0]),
      owner: 'shu' as const,
      garrisonTroops: { t1_militia: 20000, t1_light_cav: 10000, t1_short_bow: 8000 },
    };
    const target = {
      ...(nodes.find((n) => n.id === 'changan') ?? nodes[1]),
      owner: 'wei' as const,
      garrisonTroops: { t1_militia: 15000 },
    };
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei']).map(
      (g) => ({ ...g, cityId: origin.id, transfer: null, capturedBy: null })
    );
    const troopPool = { t1_militia: 30000, t1_light_cav: 12000, t1_short_bow: 9000 };
    return { nodes, origin, target, gens, troopPool };
  }

  it('選 3 將各派不同兵種兵力：驗證通過、總量與預估正確', () => {
    const { nodes, origin, target, gens, troopPool } = setup();
    const v = validateAttackAssignments({
      assignments: [
        { generalId: 'liubei', unitId: 't1_militia', troops: 8000 },
        { generalId: 'guanyu', unitId: 't1_light_cav', troops: 6000 },
        { generalId: 'zhangfei', unitId: 't1_short_bow', troops: 5000 },
      ],
      origin,
      target,
      generals: gens,
      nodes,
      troopPool,
    });
    expect(v.ok).toBe(true);
    expect(v.totalTroops).toBe(19000);
    expect(v.troopsByUnit).toEqual({ t1_militia: 8000, t1_light_cav: 6000, t1_short_bow: 5000 });
    expect(v.attackScore).toBeGreaterThan(0);
    expect(v.defenseScore).toBeGreaterThan(0);
    expect(v.targetGarrisonTroops).toBe(15000);
  });

  it('超過城內守軍／總池／統兵上限／行軍中／沒選將都擋下並寫原因', () => {
    const { nodes, origin, target, gens, troopPool } = setup();
    const over = validateAttackAssignments({
      assignments: [{ generalId: 'liubei', unitId: 't1_light_cav', troops: 11000 }],
      origin,
      target,
      generals: gens,
      nodes,
      troopPool,
    });
    expect(over.ok).toBe(false);
    expect(over.errors.join('')).toContain('城內守軍');
    const marching = gens.map((g) =>
      g.id === 'guanyu'
        ? { ...g, transfer: { fromCityId: origin.id, toCityId: target.id, path: [origin.id, target.id] } }
        : g
    );
    const blocked = validateAttackAssignments({
      assignments: [{ generalId: 'guanyu', unitId: 't1_militia', troops: 5000 }],
      origin,
      target,
      generals: marching as never,
      nodes,
      troopPool,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.errors.join('')).toContain('行軍中');
    const none = validateAttackAssignments({
      assignments: [],
      origin,
      target,
      generals: gens,
      nodes,
      troopPool,
    });
    expect(none.ok).toBe(false);
    expect(none.errors.join('')).toContain('至少要選 1 位');
  });

  it('畫面流程：我要進攻→選擇畫面→進攻○○，戰場照選擇出兵', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain('我要進攻');
    expect(app).toContain('AttackSetupModal');
    expect(app).toContain('handleLaunchAttack');
    expect(app).toContain('attackerAssignments');
    const modal = readSrc('../../components/AttackSetupModal.tsx');
    expect(modal).toContain('進攻{target.name}');
    expect(modal).toContain('勾選出征大將');
    expect(modal).toContain('部隊兵種');
    expect(modal).toContain('派多少兵');
    expect(modal).toContain('攻防預估');
  });
});

describe('怎麼玩介紹', () => {
  it('內容涵蓋目標／進攻流程／合擊差別／外交／大亂鬥／存檔離線，數字一致', () => {
    const text = HOW_TO_PLAY_SECTIONS.map((s) => s.title + s.lines.join('')).join('\n');
    for (const keyword of [
      '遊戲目標',
      '我要進攻',
      '進攻長安',
      '全體攻擊',
      '部分攻擊',
      '冷卻 3 回合',
      '每回合限 1 次',
      '外交',
      '大亂鬥',
      '存檔',
      '離線',
      '92 位',
      '43', // 第十六輪牽制後共43計
    ]) {
      expect(text).toContain(keyword);
    }
    expect(TUTORIAL_STEPS).toHaveLength(7);
    expect(TUTORIAL_STEPS.map((s) => s.body).join('')).toContain('全體攻擊');
    expect(TUTORIAL_STEPS.map((s) => s.body).join('')).toContain('我要進攻');
  });

  it('大廳、大地圖、戰鬥畫面都能開怎麼玩；離線快取版本已更新', () => {
    expect(readSrc('../../components/Lobby.tsx')).toContain('HowToPlayModal');
    expect(readSrc('../../App.tsx')).toContain('HowToPlayModal');
    const board = readSrc('../../components/BattleBoard.tsx');
    expect(board).toContain('HowToPlayModal');
    expect(board).toContain('全體攻擊');
    expect(board).toContain('部分攻擊');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v13');
  });
});
