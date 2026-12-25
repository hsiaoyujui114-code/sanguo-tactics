// 第十六輪：快速體驗、我軍等級、即時存檔、道具、牽制、繳獲、2.5D人物、劇情場景
import { describe, expect, it } from 'vitest';
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { fileURLToPath } from 'node:url';
// @ts-ignore
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');
import { createInitialGenerals, getCommandCap } from '../../data/generals';
import { createMapNodes } from '../../data/maps';
import { STRATAGEMS } from '../../data/stratagems';
import { levelStatBonus, STARTING_ITEMS } from '../../data/round16';
import { applyArmyLevelMode, duelHints, battleObjectiveText, lootForDefeatedGenerals } from '../../utils/round16';
import { createBattleState, castBattleStratagem, useBattleItem, restBattleUnit, checkBattleFinished } from '../battleEngine';
import { getEffectiveStats } from '../combat';
import { buildSaveData, normalizeSave } from '../../utils/saveGame';

function setup(levelMode?: 'catch_up' | 'level99') {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  const node = nodes.find((n) => n.id === 'changan')!;
  let gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
  if (levelMode) gens = applyArmyLevelMode(gens, 'shu', levelMode).generals;
  const g = (id: string) => gens.find((x) => x.id === id)!;
  const wei = gens.find((x) => x.faction === 'wei' && x.stats.wu >= 85) || gens.find((x) => x.faction === 'wei')!;
  const battle: any = createBattleState({
    mode: 'quick', node, attackerFaction: 'shu', defenderFaction: 'wei',
    attackers: [{ general: g('zhugeliang'), unitId: 't1_militia', troops: 20000, x: 2, y: 2 }],
    defenders: [{ general: wei, unitId: 't1_militia', troops: 50000, x: 4, y: 2 }],
    weather: 'sunny', isAutoAttacker: false, isAutoDefender: false,
    items: { attacker: { ...STARTING_ITEMS }, defender: { ...STARTING_ITEMS } },
  } as any);
  return { gens, g, wei, battle };
}

describe('第十六輪', () => {
  it('全軍99級：我軍Lv99敵軍不變，等級加成+29真生效，統兵上限封頂', () => {
    const { gens, battle } = setup('level99');
    expect(gens.filter((x) => x.faction === 'shu' && x.owned).every((x) => x.level === 99)).toBe(true);
    expect(gens.filter((x) => x.faction === 'wei').every((x) => x.level === 1)).toBe(true);
    expect(levelStatBonus(99)).toBe(29);
    const unit = battle.units[0];
    expect(unit.level).toBe(99);
    const eff = getEffectiveStats(unit, battle.units);
    expect(eff.zhi).toBeGreaterThanOrEqual(unit.stats.zhi + 20);
    const lv99 = gens.find((x) => x.id === 'guanyu')!;
    expect(getCommandCap(lv99)).toBeLessThan(220000);
  });
  it('追上最高：我軍至少Lv10，敵軍不變；原作不動', () => {
    const base = createInitialGenerals('shu', false, ['liubei', 'guanyu']);
    const caught = applyArmyLevelMode(base, 'shu', 'catch_up');
    expect(caught.targetLevel).toBe(10);
    expect(caught.generals.filter((x) => x.faction === 'shu' && x.owned).every((x) => x.level === 10)).toBe(true);
    expect(caught.generals.filter((x) => x.faction === 'wei').every((x) => x.level === 1)).toBe(true);
    expect(applyArmyLevelMode(base, 'shu', 'original').generals).toBe(base);
  });
  it('道具：回春草回15%、壯行酒回氣力士氣、清心丹解混亂，背包真扣', () => {
    const { battle } = setup();
    const u = battle.units[0];
    u.troops = 10000; u.stamina = 50; u.morale = 50; u.status.confusedTurns = 2; u.status.burnTurns = 2;
    const healed: any = useBattleItem(battle, u.id, 'herb');
    expect(healed.units[0].troops).toBe(13000);
    expect(healed.items.attacker.herb).toBe(2);
    expect(healed.units[0].acted).toBe(true);
    const wine: any = useBattleItem(battle, u.id, 'wine');
    expect(wine.units[0].stamina).toBe(80);
    expect(wine.units[0].morale).toBe(60);
    const clear: any = useBattleItem(battle, u.id, 'clear');
    expect(clear.units[0].status.confusedTurns).toBe(0);
    expect(clear.units[0].status.burnTurns).toBe(0);
    const rested: any = restBattleUnit(battle, u.id);
    expect(rested.units[0].stamina).toBe(65);
    expect(rested.logs.join()).toContain('休息');
  });
  it('牽制降士氣25（專屬35），計謀共43計', () => {
    expect(STRATAGEMS.length).toBe(43);
    expect(STRATAGEMS.some((s) => s.id === 'restrain_morale' && s.name === '牽制')).toBe(true);
    // 命中率擲骰：多試幾次至少一次命中且士氣真的降
    let hit = false;
    for (let i = 0; i < 30 && !hit; i++) {
      const { battle } = setup();
      const caster = battle.units[0]; const target = battle.units[1];
      target.x = 4; target.y = 2; // 距離2在射程3內
      const before = target.morale;
      const after: any = castBattleStratagem(battle, caster.id, 'restrain_morale', target.id);
      if (after.units[1].morale < before) {
        hit = true;
        expect(before - after.units[1].morale).toBe(35); // 諸葛亮專屬
        expect(after.logs.join()).toContain('牽制');
      }
    }
    expect(hit).toBe(true);
  });
  it('繳獲：打敗名將給黃金與裝備，summary入帳欄位齊全', () => {
    const { battle } = setup();
    battle.units[1].troops = 0;
    const loot = lootForDefeatedGenerals(battle.units, 'attacker');
    expect(loot.gold).toBeGreaterThan(100);
    const finished: any = checkBattleFinished(battle);
    expect(finished.summary.goldLooted).toBeGreaterThan(200);
    expect(finished.logs.join()).toContain('繳獲');
  });
  it('單挑距離提示與勝利條件文字', () => {
    const { battle } = setup();
    const hints = duelHints(battle.units, 'attacker');
    expect(hints[0].distance).toBe(2);
    expect(hints[0].canDuelNow).toBe(false);
    battle.units[1].x = 3;
    expect(duelHints(battle.units, 'attacker')[0].canDuelNow).toBe(true);
    expect(battleObjectiveText(battle).victory).toContain('勝利條件');
    expect(battleObjectiveText(battle).defeat).toContain('敗北條件');
  });
  it('即時存檔：battle狀態存讀一致，舊存檔補items/battle預設', () => {
    const { battle, gens } = setup();
    battle.units[0].troops = 12345;
    const data: any = buildSaveData({
      config: { roomCode: 'TEST16', mode: 'quick', maxPlayers: 6, fillWithAi: true, playerFaction: 'shu', selectedGeneralIds: [], mapPreset: 'standard_3k' } as any,
      nodes: [], generals: gens, economies: { shu: { faction: 'shu', name: '蜀漢', isPlayer: true, gold: 1, food: 1, troopPool: {}, actionPoints: 3, maxActionPoints: 3, kills: 0, score: 0, eliminated: false, inventoryEquipment: [] } } as any,
      turn: 3, weather: 'sunny', marches: [], shopSlots: [], gachaPity: 0, logs: [], relations: [], battle,
    });
    const round = normalizeSave(JSON.parse(JSON.stringify(data)));
    expect(round.battle?.units[0].troops).toBe(12345);
    expect(round.battle?.items?.attacker?.herb).toBe(3);
    const old: any = { ...data }; delete old.battle;
    expect(normalizeSave(old).battle).toBeNull();
  });
  it('接線：快速體驗/等級/小地圖/移動選單/立體人物/劇情場景都在，舌戰六角格未做', () => {
    const lobby = readSrc('../../components/Lobby.tsx');
    const app = readSrc('../../App.tsx');
    const board = readSrc('../../components/BattleBoard.tsx');
    const map = readSrc('../../components/StrategicMap.tsx');
    const story = readSrc('../../components/StorySceneModal.tsx');
    const standee = readSrc('../../components/StandeeFigure.tsx');
    expect(lobby).toContain('快速體驗跳關');
    expect(lobby).toContain('我軍等級選擇');
    expect(app).toContain('pendingQuick');
    expect(app).toContain('StorySceneModal');
    expect(board).toContain('移動完成，要做什麼');
    expect(board).toContain('即時存檔');
    expect(board).toContain('單挑距離提示');
    expect(board).toContain('StandeeFigure');
    expect(map).toContain('小地圖（點城移動視角）');
    expect(story).toContain('點對話框推進劇情');
    expect(story).toContain('紅地毯');
    expect(standee).toContain('不是可旋轉的真 3D 模型');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v13');
  });
});
