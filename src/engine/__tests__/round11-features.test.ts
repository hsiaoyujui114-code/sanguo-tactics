// 第十一輪玩法核心測試（子任務 A）：新歷史戰役、劇情模式、武將成長學計謀、
// 攻城器械、水戰船種／風向／火船、季節天氣、困難 AI 反制、新裝備。
// 注意：round11.test.ts 是第十輪小修回歸測試，本檔不覆蓋它。
import { describe, expect, it } from 'vitest';
import { EQUIPMENT_LIST, EQUIPMENT_MAP } from '../../data/equipment';
import { createInitialGenerals, GENERAL_SEEDS } from '../../data/generals';
import { createMapNodes } from '../../data/maps';
import { SCENARIOS } from '../../data/round7';
import { SHIP_TYPES, SIEGE_ENGINES, STORY_CHAPTERS } from '../../data/round11';
import { STRATAGEM_MAP } from '../../data/stratagems';
import { getEffectiveStats } from '../combat';
import { applyScenario, difficultyParams } from '../../utils/round7';
import {
  applyStoryChoice,
  canLearnStratagem,
  fireShipDamage,
  hardAiBattleDecision,
  learnableStratagemsFor,
  learnStratagem,
  navalWindModifier,
  seasonEffects,
  seasonForTurn,
  siegeEngineDamage,
  stratagemLearnLevel,
} from '../../utils/round11';
import type { BattleUnit, FactionEconomy, General } from '../../types/game';

function makeEconomies(): Record<string, FactionEconomy> {
  const base = (faction: FactionEconomy['faction']): FactionEconomy => ({
    faction,
    name: faction,
    isPlayer: faction === 'wei',
    gold: 1000,
    food: 1200,
    troopPool: {},
    actionPoints: 3,
    maxActionPoints: 3,
    kills: 0,
    score: 0,
    eliminated: false,
    inventoryEquipment: [],
  });
  return { wei: base('wei'), shu: base('shu'), wu: base('wu'), qun: base('qun') };
}

function makeGeneral(id: string, patch: Partial<General>): General {
  const base = createInitialGenerals('shu').find((g) => g.id === id)!;
  return { ...base, ...patch, stats: { ...base.stats, ...(patch.stats ?? {}) } };
}

describe('第十一輪新歷史戰役', () => {
  const newIds = ['huangjin', 'dongzhuo', 'jingzhou', 'beifa'];

  it('共八場戰役，新四場目標／經濟／回合上限互不相同', () => {
    expect(SCENARIOS).toHaveLength(8);
    const fresh = SCENARIOS.filter((s) => newIds.includes(s.id));
    expect(fresh.map((s) => s.name)).toEqual(['黃巾之亂', '董卓討伐', '荊州爭奪', '北伐後期']);
    expect(new Set(fresh.map((s) => s.objective)).size).toBe(4);
    expect(new Set(fresh.map((s) => s.turnLimit)).size).toBe(4);
    expect(new Set(fresh.map((s) => `${s.economyBonus.gold}/${s.economyBonus.food}`)).size).toBe(4);
  });

  it('新戰役城池／武將／目標 id 都真實存在於對應地圖 preset 與武將表', () => {
    const generalIds = new Set(GENERAL_SEEDS.map((g) => g.id));
    for (const scenario of SCENARIOS.filter((s) => newIds.includes(s.id))) {
      const nodeIds = new Set(createMapNodes(scenario.mapPreset).map((n) => n.id));
      for (const cityId of Object.keys(scenario.ownerOverrides)) expect(nodeIds.has(cityId)).toBe(true);
      for (const cityId of Object.keys(scenario.garrisonScale)) expect(nodeIds.has(cityId)).toBe(true);
      for (const cityId of scenario.targetCityIds) expect(nodeIds.has(cityId)).toBe(true);
      for (const [generalId, cityId] of Object.entries(scenario.generalCity)) {
        expect(generalIds.has(generalId)).toBe(true);
        expect(nodeIds.has(cityId)).toBe(true);
      }
      // 目標城開局不屬於建議勢力，applyScenario 才不會把目標濾掉
      for (const cityId of scenario.targetCityIds) {
        expect(scenario.ownerOverrides[cityId]).not.toBe(scenario.suggestedFaction);
      }
    }
  });

  it('applyScenario 套用新戰役：歸屬／駐城／經濟／目標都生效且不 mutate', () => {
    for (const scenario of SCENARIOS.filter((s) => newIds.includes(s.id))) {
      const nodes = createMapNodes(scenario.mapPreset);
      const generals = createInitialGenerals(scenario.suggestedFaction as never);
      const economies = makeEconomies();
      const result = applyScenario(
        nodes,
        generals,
        economies,
        scenario.id,
        scenario.suggestedFaction,
      );
      expect(result.targetCityIds).toEqual(scenario.targetCityIds);
      expect(result.objective).toBe(scenario.objective);
      for (const [cityId, owner] of Object.entries(scenario.ownerOverrides)) {
        expect(result.nodes.find((n) => n.id === cityId)!.owner).toBe(owner);
      }
      for (const [generalId, cityId] of Object.entries(scenario.generalCity)) {
        const g = result.generals.find((x) => x.id === generalId)!;
        expect(g.cityId).toBe(cityId);
        expect(g.owned).toBe(true);
      }
      expect(result.economies[scenario.suggestedFaction].gold).toBe(
        1000 + scenario.economyBonus.gold,
      );
      expect(result.economies[scenario.suggestedFaction].food).toBe(
        1200 + scenario.economyBonus.food,
      );
      expect(economies[scenario.suggestedFaction].gold).toBe(1000); // 輸入未被改
    }
  });
});

describe('劇情模式', () => {
  it('至少六章，對應新舊戰役，每章有對話與至少兩個選擇', () => {
    expect(STORY_CHAPTERS.length).toBeGreaterThanOrEqual(6);
    const scenarioIds = new Set(SCENARIOS.map((s) => s.id));
    // 新舊戰役都有章節
    for (const id of ['huangjin', 'dongzhuo', 'jingzhou', 'beifa', 'guandu', 'chibi']) {
      expect(STORY_CHAPTERS.some((c) => c.scenarioId === id)).toBe(true);
    }
    for (const chapter of STORY_CHAPTERS) {
      expect(scenarioIds.has(chapter.scenarioId)).toBe(true);
      expect(chapter.lines.length).toBeGreaterThanOrEqual(2);
      for (const line of chapter.lines) {
        expect(line.speaker.length).toBeGreaterThan(0);
        expect(line.text.length).toBeGreaterThan(0);
      }
      expect(chapter.choices.length).toBeGreaterThanOrEqual(2);
      expect(new Set(chapter.choices.map((c) => c.id)).size).toBe(chapter.choices.length);
      for (const choice of chapter.choices) {
        for (const key of ['gold', 'food', 'reputation', 'morale'] as const) {
          expect(typeof choice.effect[key]).toBe('number');
        }
      }
    }
  });

  it('applyStoryChoice 回傳新值與 log，不 mutate，數值有 clamp', () => {
    const econ = { gold: 1000, food: 1200, reputation: 50, morale: 50 };
    const choice = STORY_CHAPTERS[0].choices[0];
    const result = applyStoryChoice(econ, choice);
    expect(result.gold).toBe(1000 + choice.effect.gold);
    expect(result.food).toBe(1200 + choice.effect.food);
    expect(result.reputation).toBe(50 + choice.effect.reputation);
    expect(result.morale).toBe(50 + choice.effect.morale);
    expect(result.log).toContain(choice.label);
    expect(econ).toEqual({ gold: 1000, food: 1200, reputation: 50, morale: 50 });

    // clamp：金糧不為負、名聲士氣 0..100；reputation／morale 缺省以 50 計
    const extreme = applyStoryChoice(
      { gold: 10, food: 10 },
      { id: 'x', label: '極端選擇', desc: '', effect: { gold: -999, food: -999, reputation: 999, morale: -999 } },
    );
    expect(extreme.gold).toBe(0);
    expect(extreme.food).toBe(0);
    expect(extreme.reputation).toBe(100);
    expect(extreme.morale).toBe(0);
  });
});

describe('武將成長學計謀', () => {
  it('等級門檻依智力門檻分 Lv5／10／15／20，未知 id 學不了', () => {
    expect(stratagemLearnLevel('taunt')).toBe(5); // 智力門檻 50
    expect(stratagemLearnLevel('fire')).toBe(10); // 70
    expect(stratagemLearnLevel('chain')).toBe(15); // 85
    expect(stratagemLearnLevel('east_wind')).toBe(20); // 92
    expect(stratagemLearnLevel('不存在的計謀')).toBe(Infinity);
    for (const s of ['taunt', 'fire', 'chain', 'east_wind']) {
      expect(STRATAGEM_MAP[s]).toBeDefined(); // 都是 stratagems.ts 真實 id
    }
  });

  it('等級不足學不了、夠了學得成、已學不可重學、不 mutate 原武將', () => {
    const lv5 = makeGeneral('zhugeliang', { level: 5, equippedStratagems: [] });
    expect(canLearnStratagem(lv5, 'taunt')).toBe(true);
    expect(canLearnStratagem(lv5, 'fire')).toBe(false); // 需 Lv10
    expect(canLearnStratagem(lv5, 'east_wind')).toBe(false); // 需 Lv20

    const learned = learnStratagem(lv5, 'taunt');
    expect(learned).not.toBe(lv5);
    expect(learned.equippedStratagems).toEqual(['taunt']);
    expect(lv5.equippedStratagems).toEqual([]); // 原武將未被改
    expect(canLearnStratagem(learned, 'taunt')).toBe(false); // 已學不可重學
    expect(learnStratagem(learned, 'taunt').equippedStratagems).toEqual(['taunt']);

    const lv20 = makeGeneral('zhugeliang', { level: 20, equippedStratagems: [] });
    expect(canLearnStratagem(lv20, 'east_wind')).toBe(true);
    expect(learnableStratagemsFor(lv20).map((s) => s.id)).toContain('east_wind');
    expect(learnableStratagemsFor(lv5).map((s) => s.id)).not.toContain('east_wind');
    expect(learnableStratagemsFor(learned).map((s) => s.id)).not.toContain('taunt');
  });

  it('智力不足學不了（專屬武將除外）、計謀格滿學不了', () => {
    // 張飛智 45：Lv20 也學不了智力門檻 70 的火攻，但挑釁是他的專屬計謀
    const zhangfei = makeGeneral('zhangfei', { level: 20, equippedStratagems: [] });
    expect(zhangfei.stats.zhi).toBeLessThan(70);
    expect(canLearnStratagem(zhangfei, 'fire')).toBe(false);
    expect(canLearnStratagem(zhangfei, 'taunt')).toBe(true);

    // 智 50 只有一格：學滿後不能再學
    const oneSlot = makeGeneral('zhangfei', {
      level: 20,
      equippedStratagems: ['taunt'],
      stats: { wu: 98, tong: 88, zhi: 50, zheng: 38, mei: 75 },
    });
    expect(canLearnStratagem(oneSlot, 'ambush')).toBe(false);
    expect(canLearnStratagem(oneSlot, '不存在的計謀')).toBe(false);
  });
});

describe('攻城器械', () => {
  it('投石車／井闌／衝車齊全，欄位完整', () => {
    expect(SIEGE_ENGINES.map((e) => e.name)).toEqual(['投石車', '井闌', '衝車']);
    for (const engine of SIEGE_ENGINES) {
      expect(engine.costGold).toBeGreaterThan(0);
      expect(engine.gateMult).toBeGreaterThan(0);
      expect(engine.wallMult).toBeGreaterThan(0);
      expect(engine.range).toBeGreaterThanOrEqual(1);
      expect(engine.desc.length).toBeGreaterThan(0);
    }
  });

  it('siegeEngineDamage：衝車打門最痛、投石車打牆最痛、有上限', () => {
    const ram = siegeEngineDamage('battering_ram', 10000);
    const catapult = siegeEngineDamage('catapult', 10000);
    const tower = siegeEngineDamage('siege_tower', 10000);
    expect(ram.gate).toBeGreaterThan(catapult.gate);
    expect(catapult.wall).toBeGreaterThan(ram.wall);
    expect(tower.wall).toBeGreaterThan(0);
    // 兵力越多傷害越高，但有上限（操作兵力上限＋單項傷害上限 6000）
    expect(siegeEngineDamage('catapult', 20000).wall).toBeGreaterThan(catapult.wall);
    const huge = siegeEngineDamage('battering_ram', 1000000);
    expect(huge.gate).toBeLessThanOrEqual(6000);
    expect(huge.wall).toBeLessThanOrEqual(6000);
    expect(siegeEngineDamage('catapult', 0)).toEqual({ gate: 0, wall: 0 });
    expect(siegeEngineDamage('不存在的器械', 10000)).toEqual({ gate: 0, wall: 0 });
  });
});

describe('水戰擴大', () => {
  it('艨艟／樓船／火船／連環船齊全，欄位完整', () => {
    expect(SHIP_TYPES.map((s) => s.name)).toEqual(['艨艟', '樓船', '火船', '連環船']);
    for (const ship of SHIP_TYPES) {
      expect(ship.atkMult).toBeGreaterThan(0);
      expect(ship.defMult).toBeGreaterThan(0);
      expect(typeof ship.moveBonus).toBe('number');
      expect(ship.desc.length).toBeGreaterThan(0);
    }
  });

  it('navalWindModifier 順風 > 無風 > 逆風（攻擊與移動）', () => {
    for (const ship of SHIP_TYPES) {
      const tail = navalWindModifier(ship.id, 'east', 'east');
      const calm = navalWindModifier(ship.id, 'calm', 'east');
      const head = navalWindModifier(ship.id, 'east', 'west');
      expect(tail.atkMult).toBeGreaterThan(calm.atkMult);
      expect(calm.atkMult).toBeGreaterThan(head.atkMult);
      expect(tail.moveBonus).toBeGreaterThan(head.moveBonus);
      expect(tail.defMult).toBe(ship.defMult);
    }
    // 西風向西也是順風；未知船種中性
    expect(navalWindModifier('mengchong', 'west', 'west').atkMult).toBeGreaterThan(
      navalWindModifier('mengchong', 'west', 'east').atkMult,
    );
    expect(navalWindModifier('不存在的船', 'east', 'east').atkMult).toBe(1);
  });

  it('fireShipDamage 連環與順風有加成、逆風減弱、有上限', () => {
    const plain = fireShipDamage({ troops: 10000 });
    expect(fireShipDamage({ troops: 10000, chained: true })).toBeGreaterThan(plain);
    expect(fireShipDamage({ troops: 10000, wind: 'tailwind' })).toBeGreaterThan(plain);
    expect(fireShipDamage({ troops: 10000, wind: 'headwind' })).toBeLessThan(plain);
    expect(
      fireShipDamage({ troops: 10000, chained: true, wind: 'tailwind' }),
    ).toBeGreaterThan(fireShipDamage({ troops: 10000, chained: true }));
    expect(fireShipDamage({ troops: 1000000, chained: true, wind: 'tailwind' })).toBeLessThanOrEqual(8000);
    expect(fireShipDamage({ troops: 0, chained: true })).toBe(0);
  });
});

describe('季節天氣', () => {
  it('seasonForTurn 春夏秋冬循環', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(seasonForTurn)).toEqual([
      'spring',
      'summer',
      'autumn',
      'winter',
      'spring',
      'summer',
      'autumn',
      'winter',
    ]);
  });

  it('冬糧耗增加、雨火計弱、霧伏兵強（任何季節都成立）', () => {
    for (const weather of ['sunny', 'rain', 'wind', 'fog', 'winter'] as const) {
      expect(seasonEffects('winter', weather).foodMult).toBeGreaterThan(1);
    }
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      expect(seasonEffects(season, 'rain').fireMult).toBeLessThan(1);
      expect(seasonEffects(season, 'fog').ambushMult).toBeGreaterThan(1);
      const fx = seasonEffects(season, 'sunny');
      expect(fx.desc.length).toBeGreaterThan(0);
      expect(fx.moveStaminaMult).toBeGreaterThan(0);
    }
    // 夏火計比冬強、秋糧耗比冬低
    expect(seasonEffects('summer', 'sunny').fireMult).toBeGreaterThan(
      seasonEffects('winter', 'sunny').fireMult,
    );
    expect(seasonEffects('autumn', 'sunny').foodMult).toBeLessThan(
      seasonEffects('winter', 'sunny').foodMult,
    );
  });
});

describe('困難 AI 反制', () => {
  const base = {
    difficulty: 'hard' as const,
    aiAttackPower: 100,
    playerDefensePower: 100,
    aiGeneralCount: 3,
    combinedReady: true,
    playerFormation: 'yulin' as const,
    aiFormation: 'heyi' as const, // 鶴翼剋魚鱗，AI 陣型不劣
    hasStratagem: true,
  };

  it('困難且條件夠：合擊／計謀／變陣剋制／部分攻擊', () => {
    expect(hardAiBattleDecision(base).action).toBe('combined');
    // 陣型被剋（魚鱗被鶴翼剋）先變陣，即使合擊就緒
    const countered = hardAiBattleDecision({
      ...base,
      aiFormation: 'yulin',
      playerFormation: 'heyi',
    });
    expect(countered.action).toBe('counter_formation');
    expect(countered.reason).toContain('變陣');
    // 打不過且合擊未就緒 → 先用計謀
    expect(
      hardAiBattleDecision({ ...base, combinedReady: false, aiAttackPower: 60 }).action,
    ).toBe('stratagem');
    // 明顯優勢且合擊未就緒 → 部分攻擊收尾
    expect(
      hardAiBattleDecision({ ...base, combinedReady: false, aiAttackPower: 150 }).action,
    ).toBe('partial');
    // 條件未齊 → 普通攻擊
    expect(
      hardAiBattleDecision({
        ...base,
        combinedReady: false,
        hasStratagem: false,
        aiAttackPower: 100,
      }).action,
    ).toBe('normal');
    // 武將不足 3 人不能合擊
    expect(hardAiBattleDecision({ ...base, aiGeneralCount: 2 }).action).not.toBe('combined');
  });

  it('簡單／普通／未設定不亂用，一律普通攻擊', () => {
    for (const difficulty of ['easy', 'normal', undefined] as const) {
      expect(hardAiBattleDecision({ ...base, difficulty }).action).toBe('normal');
      expect(
        hardAiBattleDecision({
          ...base,
          difficulty,
          aiFormation: 'yulin',
          playerFormation: 'heyi',
        }).action,
      ).toBe('normal');
    }
  });

  it('difficultyParams 困難新增合擊／變陣旗標，既有數值不變', () => {
    const hard = difficultyParams('hard');
    expect(hard.aiUsesCombined).toBe(true);
    expect(hard.aiCounterFormation).toBe(true);
    expect(hard.aiTroopMult).toBe(1.3);
    expect(hard.aiScoreBonus).toBe(25);
    expect(hard.aiGeneralsPerAttack).toBe(3);
    for (const d of ['easy', 'normal', undefined] as const) {
      expect(difficultyParams(d).aiUsesCombined).toBe(false);
      expect(difficultyParams(d).aiCounterFormation).toBe(false);
    }
    expect(difficultyParams('easy').aiTroopMult).toBe(0.7);
    expect(difficultyParams('normal').aiTroopMult).toBe(1);
  });
});

describe('第十一輪新裝備', () => {
  const newIds = ['cixiong', 'qixing', 'wuzhui', 'zhaoye', 'liutao', 'weiliao'];

  it('至少四件神兵／名馬／兵書，欄位完整、id 不重複', () => {
    expect(newIds.length).toBeGreaterThanOrEqual(4);
    expect(new Set(EQUIPMENT_LIST.map((e) => e.id)).size).toBe(EQUIPMENT_LIST.length);
    const slots = new Set<string>();
    for (const id of newIds) {
      const eq = EQUIPMENT_MAP[id];
      expect(eq).toBeDefined();
      expect(eq.costGold).toBeGreaterThan(0);
      expect(Object.values(eq.statBonus).some((v) => (v ?? 0) > 0)).toBe(true);
      expect(eq.effectDesc.length).toBeGreaterThan(0);
      slots.add(eq.slot);
    }
    expect(slots).toEqual(new Set(['weapon', 'horse', 'book']));
  });

  it('statBonus 真實生效（getEffectiveStats），既有裝備數值不變', () => {
    const unit = {
      id: 'u1',
      side: 'attacker',
      generalId: 'liubei',
      stats: { wu: 76, tong: 84, zhi: 78, zheng: 82, mei: 99 },
      stamina: 100,
      maxStamina: 100,
      troops: 10000,
      equipment: { weapon: 'cixiong', horse: 'wuzhui', book: 'liutao' },
    } as unknown as BattleUnit;
    const eff = getEffectiveStats(unit, [unit]);
    expect(eff.wu).toBe(76 + 6 + 5); // 雌雄雙股劍武+6、烏騅馬武+5
    expect(eff.mei).toBe(99 + 6);
    expect(eff.tong).toBe(84 + 8); // 六韜統+8
    expect(eff.zhi).toBe(78 + 6);

    // 既有裝備抽查不變
    expect(EQUIPMENT_MAP.fangtian.statBonus.wu).toBe(12);
    expect(EQUIPMENT_MAP.fangtian.costGold).toBe(950);
    expect(EQUIPMENT_MAP.chitu.moveBonus).toBe(2);
    expect(EQUIPMENT_MAP.sunzi.statBonus.tong).toBe(10);
  });
});
