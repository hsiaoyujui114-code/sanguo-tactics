// 第六輪測試：陣剋陣、變陣不佔攻擊、多武將攻城、圍攻、《三國演義》新計謀。
import { describe, expect, it, vi } from 'vitest';
import {
  FORMATION_COUNTERS,
  counterFormationsAgainst,
  formationMatchup,
  getFormationCounterMult,
} from '../../data/formations';
import { STRATAGEMS, STRATAGEM_MAP } from '../../data/stratagems';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import { encirclementSidesFor, pickBestAiGenerals, quickEncirclementSides } from '../../utils/ai';
import {
  addBattleReinforcements,
  castBattleStratagem,
  createBattleState,
  switchUnitFormation,
} from '../battleEngine';
import { attackBattleUnit } from '../battleEngine';
import { calculatePhysicalDamage } from '../combat';
import type { BattleState, FormationId, General } from '../../types/game';

const ALL_FORMATIONS = Object.keys(FORMATION_COUNTERS) as FormationId[];

function makeGens() {
  return createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
}

function makeState(opts?: {
  atkFormation?: FormationId;
  defFormation?: FormationId;
  encirclementSides?: number;
  atkCount?: number;
}): BattleState {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  const node = nodes.find((n) => n.id === 'luoyang') ?? nodes[0];
  const gens = makeGens();
  const liu = gens.find((g) => g.id === 'liubei')!;
  const guan = gens.find((g) => g.id === 'guanyu')!;
  const zhang = gens.find((g) => g.id === 'zhangfei')!;
  const cao = gens.find((g) => g.id === 'caocao')!;
  const attackers = [liu, guan, zhang].slice(0, opts?.atkCount ?? 1).map((g) => ({
    general: g,
    unitId: 't1_militia',
    troops: 20000,
    formation: opts?.atkFormation ?? 'yulin',
  }));
  return createBattleState({
    mode: 'quick',
    node,
    attackerFaction: 'shu',
    defenderFaction: 'wei',
    attackers,
    defenders: [
      {
        general: cao,
        unitId: 't1_militia',
        troops: 20000,
        formation: opts?.defFormation ?? 'yulin',
      },
    ],
    weather: 'sunny',
    isAutoAttacker: true,
    isAutoDefender: true,
    encirclementSides: opts?.encirclementSides,
  });
}

/** 把攻守雙方搬到鄰接格（4,5）／（5,5），計謀與普攻都打得到。 */
function adjacent(state: BattleState): BattleState {
  const atk = state.units.find((u) => u.side === 'attacker')!;
  const def = state.units.find((u) => u.side === 'defender')!;
  atk.x = 4;
  atk.y = 5;
  def.x = 5;
  def.y = 5;
  return state;
}

/** 讓施法者學會指定計謀、體力回滿。 */
function armCaster(state: BattleState, stratagemId: string, generalId = 'zhugeliang'): BattleState {
  const atk = state.units.find((u) => u.side === 'attacker')!;
  // 諸葛亮是預設攻方第一人；若測試要別的施法者，先換 generalId
  void generalId;
  atk.equippedStratagems = [stratagemId];
  atk.stamina = atk.maxStamina;
  atk.acted = false;
  return state;
}

describe('陣剋陣相剋表', () => {
  it('8 個陣都有名字、定位、剋與被剋，不留空陣', () => {
    expect(ALL_FORMATIONS).toHaveLength(8);
    for (const fid of ALL_FORMATIONS) {
      const info = FORMATION_COUNTERS[fid];
      expect(info.name.length).toBeGreaterThan(0);
      expect(info.counters.length).toBeGreaterThanOrEqual(1);
      expect(info.counteredBy.length).toBeGreaterThanOrEqual(1);
      expect(info.counterNote.length).toBeGreaterThan(5);
    }
  });
  it('相剋是雙向一致的：A 剋 B，則 B 的被剋名單裡有 A', () => {
    for (const fid of ALL_FORMATIONS) {
      for (const target of FORMATION_COUNTERS[fid].counters) {
        expect(FORMATION_COUNTERS[target].counteredBy).toContain(fid);
      }
    }
  });
  it('倍率：剋 1.25、被剋 0.8、同陣／無關 1.0', () => {
    expect(getFormationCounterMult('yulin', 'fengshi')).toBe(1.25);
    expect(getFormationCounterMult('fengshi', 'yulin')).toBe(0.8);
    expect(getFormationCounterMult('yulin', 'yulin')).toBe(1.0);
    expect(getFormationCounterMult('yulin', 'fangyuan')).toBe(1.0);
    expect(getFormationCounterMult('bagua', 'heyi')).toBe(1.25);
    expect(getFormationCounterMult('fengshi', 'bagua')).toBe(1.25);
  });
  it('對照結果：優勢 +12% 勝率、劣勢 −12%、平手 0', () => {
    expect(formationMatchup('yulin', 'fengshi').relation).toBe('advantage');
    expect(formationMatchup('yulin', 'fengshi').winChanceDelta).toBe(12);
    expect(formationMatchup('fengshi', 'yulin').relation).toBe('disadvantage');
    expect(formationMatchup('fengshi', 'yulin').winChanceDelta).toBe(-12);
    expect(formationMatchup('yulin', 'fangyuan').relation).toBe('even');
    expect(formationMatchup('yulin', 'fangyuan').winChanceDelta).toBe(0);
  });
  it('反剋建議：對方魚鱗陣，換鶴翼陣能反剋', () => {
    expect(counterFormationsAgainst('yulin')).toContain('heyi');
    expect(counterFormationsAgainst('fengshi')).toContain('yulin');
  });
  it('陣剋真的進傷害公式：剋方比被剋方打得痛', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99); // 不暴擊，傷害可比
    try {
      const adv = makeState({ atkFormation: 'yulin', defFormation: 'fengshi' });
      const dis = makeState({ atkFormation: 'fengshi', defFormation: 'yulin' });
      const aAtk = adv.units.find((u) => u.side === 'attacker')!;
      const aDef = adv.units.find((u) => u.side === 'defender')!;
      const dAtk = dis.units.find((u) => u.side === 'attacker')!;
      const dDef = dis.units.find((u) => u.side === 'defender')!;
      const dmgAdv = calculatePhysicalDamage(adv, aAtk, aDef).damage;
      const dmgDis = calculatePhysicalDamage(dis, dAtk, dDef).damage;
      // 剋 1.25 vs 被剋 0.8，差距至少 1.4 倍（其餘陣形攻防加成會拉開更多，只驗下限）
      expect(dmgAdv).toBeGreaterThan(dmgDis * 1.4);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('變陣不佔攻擊', () => {
  it('變陣後 acted 還是 false，本回合還能攻擊', () => {
    const state = adjacent(makeState({ atkFormation: 'yulin' }));
    const unit = state.units.find((u) => u.side === 'attacker')!;
    const switched = switchUnitFormation(state, unit.id, 'fengshi');
    const u = switched.units.find((x) => x.id === unit.id)!;
    expect(u.formation).toBe('fengshi');
    expect(u.acted).toBe(false);
    expect(u.formationChanged).toBe(true);
    expect(u.stamina).toBe(unit.stamina - 5);
    // 變完陣立刻攻擊同一目標，真的打得出去（不是自動開打，是玩家按了攻擊才打）
    const def = switched.units.find((x) => x.side === 'defender')!;
    const before = def.troops;
    const after = attackBattleUnit(switched, u.id, def.id);
    const defAfter = after.units.find((x) => x.id === def.id)!;
    expect(defAfter.troops).toBeLessThan(before);
  });
  it('每回合只能變一次陣：第二次變陣被擋、回傳原狀態', () => {
    const state = makeState({ atkFormation: 'yulin' });
    const unit = state.units.find((u) => u.side === 'attacker')!;
    const once = switchUnitFormation(state, unit.id, 'fengshi');
    expect(once.units.find((x) => x.id === unit.id)?.formation).toBe('fengshi');
    const twice = switchUnitFormation(once, unit.id, 'heyi');
    expect(twice).toBe(once);
    expect(twice.units.find((x) => x.id === unit.id)?.formation).toBe('fengshi');
  });
  it('變陣不自動開打：只變陣，敵軍兵力不變、戰鬥未結束', () => {
    const state = adjacent(makeState());
    const unit = state.units.find((u) => u.side === 'attacker')!;
    const defBefore = state.units.find((x) => x.side === 'defender')!.troops;
    const switched = switchUnitFormation(state, unit.id, 'heyi');
    expect(switched.units.find((x) => x.side === 'defender')!.troops).toBe(defBefore);
    expect(switched.finished).toBe(false);
  });
});

describe('多武將出征與圍攻', () => {
  it('一次派 3 位武將：戰場上有 3 支攻方部隊、出生點不重疊', () => {
    const state = makeState({ atkCount: 3 });
    const atks = state.units.filter((u) => u.side === 'attacker');
    expect(atks).toHaveLength(3);
    const spots = new Set(atks.map((u) => `${u.x},${u.y}`));
    expect(spots.size).toBe(3);
    expect(new Set(atks.map((u) => u.generalId)).size).toBe(3);
  });
  it('圍攻 3 面：傷害倍率 1.2、守軍士氣 −10、守軍無路可退', () => {
    const state = makeState({ encirclementSides: 3 });
    expect(state.encirclementSides).toBe(3);
    expect(state.encirclementMult).toBeCloseTo(1.2);
    const def = state.units.find((u) => u.side === 'defender')!;
    expect(def.morale).toBe(75); // 開局 85 − 5×(3−1)
    expect(def.status.noRetreatTurns).toBe(2);
  });
  it('單面進攻：倍率 1.0、守軍士氣不變', () => {
    const state = makeState({ encirclementSides: 1 });
    expect(state.encirclementMult).toBe(1.0);
    expect(state.units.find((u) => u.side === 'defender')!.morale).toBe(85);
  });
  it('圍攻加成進傷害：3 面圍攻比單面打得痛約 20%', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    try {
      const single = adjacent(makeState({ encirclementSides: 1 }));
      const enc = adjacent(makeState({ encirclementSides: 3 }));
      const dmgSingle = calculatePhysicalDamage(
        single,
        single.units.find((u) => u.side === 'attacker')!,
        single.units.find((u) => u.side === 'defender')!
      ).damage;
      const dmgEnc = calculatePhysicalDamage(
        enc,
        enc.units.find((u) => u.side === 'attacker')!,
        enc.units.find((u) => u.side === 'defender')!
      ).damage;
      expect(dmgEnc / dmgSingle).toBeCloseTo(1.2, 1);
    } finally {
      spy.mockRestore();
    }
  });
  it('援軍加入進行中的戰鬥：同一場多一支部隊，不另開戰鬥', () => {
    const state = makeState({ atkCount: 1 });
    const gens = makeGens();
    const guan = gens.find((g) => g.id === 'guanyu')!;
    const joined = addBattleReinforcements(state, 'attacker', 'shu', [
      { general: guan, unitId: 't1_militia', troops: 20000, formation: 'fengshi' },
    ]);
    expect(joined.units.filter((u) => u.side === 'attacker')).toHaveLength(2);
    expect(joined.finished).toBe(false);
    expect(joined.logs.join('')).toContain('援軍抵達');
  });
  it('圍攻面數：不同出發城算不同面，同一出發城派再多武將也只算一面', () => {
    const marches = [
      { fromNodeId: 'a', toNodeId: 'x', owner: 'shu' as const },
      { fromNodeId: 'b', toNodeId: 'x', owner: 'shu' as const },
      { fromNodeId: 'a', toNodeId: 'x', owner: 'shu' as const },
      { fromNodeId: 'c', toNodeId: 'y', owner: 'shu' as const },
    ];
    expect(encirclementSidesFor(marches, 'x', 'shu', 'a')).toBe(2);
    expect(encirclementSidesFor(marches, 'x', 'shu', 'd')).toBe(3);
    expect(encirclementSidesFor(marches, 'y', 'shu', 'c')).toBe(1);
  });
  it('快速遊戲圍攻：目標周邊友城數就是面數', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    // 洛陽鄰居裡屬蜀的城數＋出發城：至少出發城本身算 1 面
    const sides = quickEncirclementSides(nodes, 'luoyang', 'shu', 'changan');
    expect(sides).toBeGreaterThanOrEqual(1);
    expect(sides).toBeLessThanOrEqual(4);
  });
  it('AI 攻城挑最強的 2 位武將', () => {
    const gens = makeGens();
    const top2 = pickBestAiGenerals(gens, 'shu', 2);
    expect(top2).toHaveLength(2);
    const sorted = [...gens]
      .filter((g) => g.faction === 'shu' && !g.capturedBy)
      .sort((a, b) => b.stats.wu + b.stats.tong - (a.stats.wu + a.stats.tong));
    expect(top2[0].id).toBe(sorted[0].id);
    expect(top2[1].id).toBe(sorted[1].id);
  });
});

describe('《三國演義》新計謀', () => {
  it('計謀總數 36 → 42，新 6 計都在表裡、有射程與耗體', () => {
    expect(STRATAGEMS.length).toBe(43); // 第十六輪牽制
    for (const id of ['siege_starve', 'tunnel', 'feigned_retreat', 'raid_supply', 'surrender', 'challenge']) {
      const s = STRATAGEM_MAP[id];
      expect(s).toBeDefined();
      expect(s.staminaCost).toBeGreaterThan(0);
      expect(s.cooldown).toBeGreaterThan(0);
    }
    expect(STRATAGEM_MAP['raid_supply'].scope).toBe('both');
    expect(STRATAGEM_MAP['siege_starve'].scope).toBe('battle');
  });

  it('掘地道：攻城戰城門 −20%、城牆 −15%', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const state = adjacent(armCaster(makeState(), 'tunnel'));
      const def = state.units.find((u) => u.side === 'defender')!;
      const gateBefore = state.gateHp;
      const wallBefore = state.wallHp;
      const after = castBattleStratagem(state, state.units.find((u) => u.side === 'attacker')!.id, 'tunnel', def.id);
      expect(after.gateHp).toBeLessThan(gateBefore);
      expect(after.wallHp).toBeLessThan(wallBefore);
      expect(after.logs.join('')).toContain('掘地道');
    } finally {
      spy.mockRestore();
    }
  });

  it('圍城斷糧：全體守軍體力 −20、士氣下降', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const state = adjacent(armCaster(makeState(), 'siege_starve'));
      const def = state.units.find((u) => u.side === 'defender')!;
      const stamBefore = def.stamina;
      const moraleBefore = def.morale;
      const after = castBattleStratagem(state, state.units.find((u) => u.side === 'attacker')!.id, 'siege_starve', def.id);
      const defAfter = after.units.find((u) => u.side === 'defender')!;
      expect(defAfter.stamina).toBe(stamBefore - 20);
      expect(defAfter.morale).toBeLessThan(moraleBefore);
      expect(after.logs.join('')).toContain('圍城斷糧');
    } finally {
      spy.mockRestore();
    }
  });

  it('詐敗誘敵：目標被引向我方、防禦 −25% 2 回合', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const state = adjacent(armCaster(makeState(), 'feigned_retreat'));
      // 施法者退到 (3,5)，目標 (5,5) 才有空格可被引進來（中間 (4,5) 是空的）
      const atk0 = state.units.find((u) => u.side === 'attacker')!;
      atk0.x = 3;
      const def = state.units.find((u) => u.side === 'defender')!;
      const distBefore = Math.abs(def.x - 3) + Math.abs(def.y - 5);
      const after = castBattleStratagem(state, state.units.find((u) => u.side === 'attacker')!.id, 'feigned_retreat', def.id);
      const defAfter = after.units.find((u) => u.side === 'defender')!;
      const distAfter = Math.abs(defAfter.x - 3) + Math.abs(defAfter.y - 5);
      expect(distAfter).toBeLessThan(distBefore);
      expect(defAfter.status.defDebuffTurns).toBe(2);
      expect(defAfter.status.defDebuffRatio).toBe(0.25);
    } finally {
      spy.mockRestore();
    }
  });

  it('劫糧道（戰鬥）：目標體力 −30、士氣下降', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const state = adjacent(armCaster(makeState(), 'raid_supply'));
      const def = state.units.find((u) => u.side === 'defender')!;
      const after = castBattleStratagem(state, state.units.find((u) => u.side === 'attacker')!.id, 'raid_supply', def.id);
      const defAfter = after.units.find((u) => u.side === 'defender')!;
      expect(defAfter.stamina).toBe(def.stamina - 30);
      expect(defAfter.morale).toBeLessThan(def.morale);
    } finally {
      spy.mockRestore();
    }
  });

  it('叫陣：目標被挑釁、士氣 −10，我方士氣 +10', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const state = adjacent(armCaster(makeState(), 'challenge'));
      const atk = state.units.find((u) => u.side === 'attacker')!;
      const def = state.units.find((u) => u.side === 'defender')!;
      const after = castBattleStratagem(state, atk.id, 'challenge', def.id);
      const defAfter = after.units.find((u) => u.side === 'defender')!;
      const atkAfter = after.units.find((u) => u.side === 'attacker')!;
      expect(defAfter.status.tauntedById).toBe(atk.id);
      expect(defAfter.morale).toBeLessThan(def.morale);
      expect(atkAfter.morale).toBeGreaterThan(atk.morale);
    } finally {
      spy.mockRestore();
    }
  });

  it('勸降：士氣盛、兵足時發動前就被擋，不扣體力', () => {
    const state = adjacent(armCaster(makeState(), 'surrender'));
    const atk = state.units.find((u) => u.side === 'attacker')!;
    const def = state.units.find((u) => u.side === 'defender')!;
    expect(def.morale).toBeGreaterThanOrEqual(45);
    const after = castBattleStratagem(state, atk.id, 'surrender', def.id);
    const atkAfter = after.units.find((u) => u.side === 'attacker')!;
    expect(atkAfter.stamina).toBe(atk.stamina);
    expect(after.units.find((u) => u.side === 'defender')!.troops).toBe(def.troops);
    expect(after.logs.join('')).toContain('勸降');
  });

  it('勸降：士氣崩潰（≤20）且殘兵（≤10%）必定投降、戰後必定俘虜', () => {
    const state = adjacent(armCaster(makeState(), 'surrender'));
    const atk = state.units.find((u) => u.side === 'attacker')!;
    const def = state.units.find((u) => u.side === 'defender')!;
    def.morale = 15;
    def.troops = Math.floor(def.maxTroops * 0.05);
    const after = castBattleStratagem(state, atk.id, 'surrender', def.id);
    expect(after.units.find((u) => u.side === 'defender')!.troops).toBe(0);
    expect(after.surrenderedGeneralIds).toContain(def.generalId);
    expect(after.summary?.capturedGeneralIds).toContain(def.generalId);
    expect(after.logs.join('')).toContain('投降');
  });
});
