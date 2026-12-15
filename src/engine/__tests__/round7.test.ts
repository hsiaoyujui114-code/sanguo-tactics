// 第七輪測試：劇本、建築、難度、事件、外交、糧道、水戰、忠誠、成就、
// 自創武將／地圖、回放、招募缺口、圍攻補算、雲端存檔未設定狀態。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACHIEVEMENTS,
  BUILDINGS,
  DIFFICULTIES,
  ROUND7_EVENTS,
  SCENARIOS,
} from '../../data/round7';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals, GENERAL_SEEDS } from '../../data/generals';
import {
  adjustAiScore,
  allyHelpDecision,
  applyCustomMap,
  applyScenario,
  buildingCost,
  buildingEffects,
  canBuildBuilding,
  customGeneralToGeneral,
  difficultyParams,
  encirclementAfterReinforcement,
  evaluateAchievements,
  loadAchievements,
  loadCustomGeneral,
  loadCustomMap,
  loyaltyDrift,
  makeReplaySteps,
  marriageAllianceEffect,
  navalModifier,
  prisonerOutcome,
  recruitBlockReason,
  reputationAfterBetrayal,
  rollRound7Event,
  saveAchievements,
  saveCustomGeneral,
  saveCustomMap,
  shouldDefect,
  supplyNeed,
  supplyStatus,
  tributeCost,
  validateCustomGeneral,
  validateCustomMap,
  type CustomGeneralInput,
} from '../../utils/round7';
import {
  cloudStatusText,
  downloadSaveFromCloud,
  isCloudConfigured,
  uploadSaveToCloud,
} from '../../utils/cloudSave';
import type { FactionEconomy } from '../../types/game';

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

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

describe('第七輪資料表', () => {
  it('難度三種、建築五種、成就至少 8、事件至少 6', () => {
    expect(DIFFICULTIES.map((d) => d.id)).toEqual(['easy', 'normal', 'hard']);
    expect(BUILDINGS.map((b) => b.id)).toEqual(['barracks', 'farm', 'market', 'arrowTower', 'wall']);
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(8);
    expect(ROUND7_EVENTS.length).toBeGreaterThanOrEqual(6);
    expect(ROUND7_EVENTS.map((e) => e.name)).toContain('黃巾起義');
  });

  it('八個劇本的城池／武將 id 都真實存在於對應地圖與武將表（第十一輪新增四場）', () => {
    expect(SCENARIOS.map((s) => s.id)).toEqual([
      'guandu',
      'chibi',
      'yiling',
      'wuzhangyuan',
      'huangjin',
      'dongzhuo',
      'jingzhou',
      'beifa',
    ]);
    const generalIds = new Set(GENERAL_SEEDS.map((g) => g.id));
    for (const scenario of SCENARIOS) {
      const nodeIds = new Set(createMapNodes(scenario.mapPreset).map((n) => n.id));
      for (const cityId of Object.keys(scenario.ownerOverrides)) expect(nodeIds.has(cityId)).toBe(true);
      for (const cityId of Object.keys(scenario.garrisonScale)) expect(nodeIds.has(cityId)).toBe(true);
      for (const [generalId, cityId] of Object.entries(scenario.generalCity)) {
        expect(generalIds.has(generalId)).toBe(true);
        expect(nodeIds.has(cityId)).toBe(true);
      }
    }
  });
});

describe('applyScenario', () => {
  it('官渡：改歸屬、守軍縮放、武將駐城、經濟加成，且不 mutate 輸入', () => {
    const nodes = createMapNodes('standard_3k');
    const generals = createInitialGenerals('wei');
    const economies = makeEconomies();
    const yeBefore = nodes.find((n) => n.id === 'ye')!;
    const guanduGarrisonBefore = Object.values(
      nodes.find((n) => n.id === 'guandu')!.garrisonTroops,
    ).reduce((a, b) => a + b, 0);

    const result = applyScenario(nodes, generals, economies, 'guandu', 'wei');

    expect(result.objective).toContain('官渡');
    expect(result.nodes.find((n) => n.id === 'ye')!.owner).toBe('qun');
    expect(result.nodes.find((n) => n.id === 'guandu')!.owner).toBe('qun');
    const guanduGarrisonAfter = Object.values(
      result.nodes.find((n) => n.id === 'guandu')!.garrisonTroops,
    ).reduce((a, b) => a + b, 0);
    expect(guanduGarrisonAfter).toBeGreaterThan(guanduGarrisonBefore);
    const yuanshao = result.generals.find((g) => g.id === 'yuanshao')!;
    expect(yuanshao.cityId).toBe('ye');
    expect(yuanshao.owned).toBe(true);
    expect(result.generals.find((g) => g.id === 'caocao')!.cityId).toBe('xuchang');
    expect(result.economies.wei.gold).toBe(1300);
    expect(result.economies.wei.food).toBe(1800);
    expect(result.economies.shu.gold).toBe(1000);
    // 輸入未被改動
    expect(yeBefore.owner).toBe('wei');
    expect(economies.wei.gold).toBe(1000);
    expect(generals.find((g) => g.id === 'yuanshao')!.cityId).toBeNull();
  });

  it('赤壁：守赤壁、魏軍壓境襄陽', () => {
    const result = applyScenario(
      createMapNodes('river_naval'),
      createInitialGenerals('wu'),
      makeEconomies(),
      'chibi',
      'wu',
    );
    expect(result.nodes.find((n) => n.id === 'chibi')!.owner).toBe('wu');
    expect(result.nodes.find((n) => n.id === 'xiangyang')!.owner).toBe('wei');
    expect(result.generals.find((g) => g.id === 'zhouyu')!.cityId).toBe('chibi');
    expect(result.economies.wu.food).toBe(2000);
  });
});

describe('建築', () => {
  it('費用隨等級上升', () => {
    expect(buildingCost('farm', 0)).toEqual({ gold: 200, food: 50 });
    expect(buildingCost('farm', 1).gold).toBe(400);
    expect(buildingCost('wall', 2).gold).toBe(1200);
  });

  it('效果加總正確，undefined 全為 0', () => {
    expect(buildingEffects(undefined).foodPerTurn).toBe(0);
    const fx = buildingEffects({ barracks: 2, farm: 3, market: 1, arrowTower: 2, wall: 1 });
    expect(fx.recruitBonusTroops).toBe(10000);
    expect(fx.foodPerTurn).toBe(240);
    expect(fx.goldPerTurn).toBe(80);
    expect(fx.wallHpBonus).toBe(10000);
    expect(fx.gateHpBonus).toBe(5000);
    expect(fx.arrowDamage).toBe(1600);
    expect(fx.garrisonMorale).toBe(2 + 4 + 1);
  });

  it('canBuildBuilding：非自己城、滿級、錢不夠都擋下', () => {
    const econ = { gold: 1000, food: 1000 };
    expect(canBuildBuilding({ owner: 'shu' }, econ, 'farm', 'wei').ok).toBe(false);
    expect(canBuildBuilding({ owner: 'wei', buildings: { farm: 3 } }, econ, 'farm', 'wei').ok).toBe(false);
    expect(canBuildBuilding({ owner: 'wei' }, { gold: 10, food: 1000 }, 'farm', 'wei').reason).toContain('金幣不足');
    expect(canBuildBuilding({ owner: 'wei' }, econ, 'farm', 'wei').ok).toBe(true);
  });
});

describe('AI 難度', () => {
  it('difficultyParams 三檔與未設定（=普通）', () => {
    expect(difficultyParams('easy').aiAttacksPlayer).toBe(false);
    expect(difficultyParams('easy').aiTroopMult).toBeLessThan(1);
    expect(difficultyParams('hard').aiUsesSupplyCut).toBe(true);
    expect(difficultyParams('hard').aiEncircles).toBe(true);
    expect(difficultyParams('hard').aiTroopMult).toBeGreaterThan(1);
    expect(difficultyParams(undefined)).toEqual(difficultyParams('normal'));
  });

  it('adjustAiScore：簡單不打玩家城回 -100、困難挑弱城與斷糧城加分', () => {
    expect(adjustAiScore(50, 'easy', { targetOwner: 'wei', playerFaction: 'wei' })).toBe(-100);
    expect(adjustAiScore(50, 'easy', { targetOwner: 'shu', playerFaction: 'wei' })).toBeLessThan(50);
    expect(adjustAiScore(50, 'normal')).toBe(50);
    const hardPlain = adjustAiScore(50, 'hard');
    expect(hardPlain).toBeGreaterThan(50);
    expect(adjustAiScore(50, 'hard', { isSupplyCity: true })).toBeGreaterThan(hardPlain);
    expect(adjustAiScore(50, 'hard', { targetGarrison: 10000 })).toBeGreaterThan(hardPlain);
    expect(adjustAiScore(50, 'hard', { targetGarrison: 40000 })).toBe(hardPlain);
  });
});

describe('隨機事件', () => {
  it('非 4 的倍數回合不觸發；第 4 回合可觸發且效果齊全', () => {
    expect(rollRound7Event(1, () => 0)).toBeNull();
    expect(rollRound7Event(3, () => 0)).toBeNull();
    const event = rollRound7Event(4, () => 0);
    expect(event).not.toBeNull();
    expect(event!.id).toBe('yellow_turban');
    expect(event!.banditCity).toBe(true);
    expect(typeof event!.gold).toBe('number');
  });

  it('擲骰平安無事時回 null；權重尾端挑得到商旅', () => {
    expect(rollRound7Event(8, () => 0.99)).toBeNull();
    let call = 0;
    const event = rollRound7Event(8, () => (call++ === 0 ? 0 : 0.99));
    expect(event!.id).toBe('merchant');
    expect(event!.gold).toBeGreaterThan(0);
  });
});

describe('外交', () => {
  it('進貢費用隨名聲上升；背叛扣名聲有下限；聯姻效果', () => {
    expect(tributeCost(0)).toBe(200);
    expect(tributeCost(50)).toBeGreaterThan(tributeCost(0));
    expect(reputationAfterBetrayal(80)).toBe(50);
    expect(reputationAfterBetrayal(10)).toBe(0);
    expect(marriageAllianceEffect()).toEqual({ reputation: 10, loyalty: 5, truceTurns: 10, goldCost: 300 }); // 第八輪聯姻聘禮 300 金
  });

  it('盟友救援：名聲高易來援、進攻者是盟友自己不援', () => {
    expect(
      allyHelpDecision({ allyFaction: 'shu', attackerFaction: 'wei', reputation: 100, random: () => 0 }).helps,
    ).toBe(true);
    expect(
      allyHelpDecision({ allyFaction: 'shu', attackerFaction: 'wei', reputation: 0, random: () => 0.99 }).helps,
    ).toBe(false);
    expect(
      allyHelpDecision({ allyFaction: 'wei', attackerFaction: 'wei', reputation: 100, random: () => 0 }).helps,
    ).toBe(false);
  });
});

describe('糧道補給', () => {
  it('supplyNeed 以萬算：4萬兵走 3 格耗 240 糧', () => {
    expect(supplyNeed(40000, 3)).toBe(240);
    expect(supplyNeed(0, 3)).toBe(0);
    expect(supplyNeed(5000, 1)).toBe(20);
  });

  it('supplyStatus：充足／不足／被斷糧', () => {
    expect(supplyStatus({ troops: 40000, distance: 3, food: 1000 }).ok).toBe(true);
    const short = supplyStatus({ troops: 40000, distance: 3, food: 100 });
    expect(short.ok).toBe(false);
    expect(short.moralePenalty).toBe(10);
    const cut = supplyStatus({ troops: 40000, distance: 3, food: 9999, supplyCut: true });
    expect(cut.ok).toBe(false);
    expect(cut.moralePenalty).toBe(20);
  });
});

describe('水戰', () => {
  it('水軍水上優勢、陸軍水上劣勢', () => {
    const navy = navalModifier({ isNavy: true, terrain: 'water', wind: 'calm', movingEast: true });
    expect(navy.damageMult).toBeCloseTo(1.3);
    expect(navy.moveBonus).toBe(1);
    const land = navalModifier({ isNavy: false, terrain: 'water', wind: 'calm', movingEast: true });
    expect(land.damageMult).toBeLessThan(1);
  });

  it('順風加成、火船在水上大傷、陸上無效', () => {
    const tail = navalModifier({ isNavy: true, terrain: 'water', wind: 'east', movingEast: true });
    expect(tail.damageMult).toBeCloseTo(1.45);
    const fire = navalModifier({ isNavy: true, terrain: 'water', wind: 'east', movingEast: true, fireShip: true });
    expect(fire.damageMult).toBeCloseTo(1.95);
    const fireOnLand = navalModifier({ isNavy: false, terrain: 'plain', wind: 'east', movingEast: true, fireShip: true });
    expect(fireOnLand.damageMult).toBe(1);
  });
});

describe('忠誠與俘虜', () => {
  it('loyaltyDrift：名聲、設宴、敗仗', () => {
    expect(loyaltyDrift({ loyalty: 80, reputation: 80 })).toBe(2);
    expect(loyaltyDrift({ loyalty: 80, reputation: 10 })).toBe(-2);
    expect(loyaltyDrift({ loyalty: 80, reputation: 50, paidFeast: true })).toBe(6);
    expect(loyaltyDrift({ loyalty: 80, reputation: 50, lostBattle: true })).toBe(-3);
    expect(loyaltyDrift({ loyalty: 100, reputation: 80, paidFeast: true })).toBe(0);
  });

  it('shouldDefect 與 prisonerOutcome', () => {
    expect(shouldDefect(90, () => 0)).toBe(false);
    expect(shouldDefect(0, () => 0.1)).toBe(true);
    expect(shouldDefect(0, () => 0.9)).toBe(false);
    expect(prisonerOutcome('release').reputation).toBeGreaterThan(0);
    expect(prisonerOutcome('execute').reputation).toBeLessThan(0);
    expect(prisonerOutcome('recruit').loyaltyAll).toBeGreaterThan(0);
  });
});

describe('成就', () => {
  it('evaluateAchievements 進度與解鎖（含統一與殲敵 30萬）', () => {
    const list = evaluateAchievements({
      generalsOwned: 12,
      citiesOwned: 19,
      totalCities: 19,
      duelsWon: 5,
      duelStreak: 2,
      siegesWon: 3,
      kills: 300000,
      encirclementWins: 1,
      surrenders: 0,
    });
    const byId = Object.fromEntries(list.map((a) => [a.id, a]));
    expect(byId.generals_10.unlocked).toBe(true);
    expect(byId.generals_30.unlocked).toBe(false);
    expect(byId.unify.unlocked).toBe(true);
    expect(byId.duels_5.unlocked).toBe(true);
    expect(byId.duel_streak_3.unlocked).toBe(false);
    expect(byId.kills_300k.unlocked).toBe(true);
    expect(byId.encirclement_win.unlocked).toBe(true);
    expect(byId.surrender_1.unlocked).toBe(false);
  });

  it('成就 localStorage 存讀', () => {
    expect(loadAchievements()).toEqual([]);
    const list = evaluateAchievements({
      generalsOwned: 1, citiesOwned: 1, totalCities: 19, duelsWon: 0, siegesWon: 0, kills: 0,
    });
    saveAchievements(list);
    expect(loadAchievements()).toHaveLength(list.length);
  });
});

describe('自創武將／地圖', () => {
  const input: CustomGeneralInput = {
    name: '小睿',
    faction: 'shu',
    wu: 88, tong: 90, zhi: 95, zheng: 70, mei: 92,
    deed: '少年軍師',
    color: '#22c55e',
  };

  it('validateCustomGeneral 擋空白名、壞勢力、超界能力', () => {
    expect(validateCustomGeneral(input).ok).toBe(true);
    expect(validateCustomGeneral({ ...input, name: ' ' }).ok).toBe(false);
    expect(validateCustomGeneral({ ...input, faction: 'neutral' }).ok).toBe(false);
    expect(validateCustomGeneral({ ...input, wu: 101 }).ok).toBe(false);
    expect(validateCustomGeneral({ ...input, mei: 0 }).ok).toBe(false);
  });

  it('customGeneralToGeneral：custom_ id、owned、忠誠 90、tasks 空', () => {
    const general = customGeneralToGeneral(input);
    expect(general.id.startsWith('custom_')).toBe(true);
    expect(general.owned).toBe(true);
    expect(general.loyalty).toBe(90);
    expect(general.primaryStat).toBe('zhi');
    expect(general.tasks).toEqual({
      siegesWon: 0, duelsWon: 0, stratagemsHit: 0, troopsKilled: 0, completedTasks: [],
    });
    expect(general.stats.wu).toBe(88);
  });

  it('自創武將／地圖 localStorage 存讀', () => {
    saveCustomGeneral(input);
    expect(loadCustomGeneral()?.name).toBe('小睿');
    saveCustomMap({ name: '我的地圖', owners: { xuchang: 'shu' } });
    expect(loadCustomMap()?.owners.xuchang).toBe('shu');
  });

  it('validateCustomMap 與 applyCustomMap（不 mutate）', () => {
    const nodes = createMapNodes('standard_3k');
    const ids = nodes.map((n) => n.id);
    expect(validateCustomMap({ name: '圖', owners: { xuchang: 'shu' } }, ids).ok).toBe(true);
    expect(validateCustomMap({ name: '圖', owners: { nowhere: 'shu' } }, ids).ok).toBe(false);
    expect(validateCustomMap({ name: '圖', owners: { xuchang: 'neutral' } }, ids).ok).toBe(false);
    const applied = applyCustomMap(nodes, { name: '圖', owners: { xuchang: 'shu' } });
    expect(applied.find((n) => n.id === 'xuchang')!.owner).toBe('shu');
    expect(nodes.find((n) => n.id === 'xuchang')!.owner).toBe('wei');
  });
});

describe('回放與補缺口', () => {
  it('makeReplaySteps 逐步 log 與單位快照，空 log 至少一步', () => {
    const steps = makeReplaySteps({
      turn: 3,
      logs: ['開戰', '關羽斬將', '城門破了'],
      units: [{ id: 'u1', generalName: '關羽', side: 'attacker', x: 1, y: 2, troops: 20000, morale: 90 }],
      gateHp: 0,
      wallHp: 5000,
    });
    expect(steps).toHaveLength(3);
    expect(steps[1].log).toBe('關羽斬將');
    expect(steps[1].units[0].name).toBe('關羽');
    expect(steps[1].units[0].troops).toBe(20000);
    expect(makeReplaySteps({ turn: 1, logs: [], units: [], gateHp: 100, wallHp: 100 })).toHaveLength(1);
  });

  it('recruitBlockReason：非玩家城提示、玩家城 null', () => {
    expect(recruitBlockReason({ owner: 'wei', name: '許昌' }, 'wei')).toBeNull();
    const reason = recruitBlockReason({ owner: 'shu', name: '成都' }, 'wei');
    expect(reason).toContain('成都');
    expect(reason).toContain('不能在這裡招募');
    expect(recruitBlockReason(null, 'wei')).not.toBeNull();
  });

  it('encirclementAfterReinforcement 補算面數／倍率／士氣／無路可退', () => {
    expect(encirclementAfterReinforcement(1, 0)).toEqual({
      sides: 1, mult: 1, moralePenalty: 0, noRetreat: false,
    });
    expect(encirclementAfterReinforcement(1, 1)).toEqual({
      sides: 2, mult: 1.1, moralePenalty: 5, noRetreat: false,
    });
    const three = encirclementAfterReinforcement(2, 1);
    expect(three.sides).toBe(3);
    expect(three.mult).toBeCloseTo(1.2);
    expect(three.noRetreat).toBe(true);
    expect(encirclementAfterReinforcement(3, 5).sides).toBe(4);
    expect(encirclementAfterReinforcement(3, 5).mult).toBeCloseTo(1.3);
  });
});

describe('雲端存檔（未設定）', () => {
  it('isCloudConfigured false，狀態文字含尚未設定與只存本機', () => {
    expect(isCloudConfigured()).toBe(false);
    expect(cloudStatusText()).toContain('尚未設定');
    expect(cloudStatusText()).toContain('只存本機');
  });

  it('上傳／下載未設定一律 ok:false，不假裝成功', async () => {
    const up = await uploadSaveToCloud('slot1', { hello: 'world' });
    expect(up.ok).toBe(false);
    expect(up.reason).toContain('尚未設定');
    const down = await downloadSaveFromCloud('slot1');
    expect(down.ok).toBe(false);
    expect(down.reason).toContain('尚未設定');
    expect(down.data).toBeUndefined();
  });
});
