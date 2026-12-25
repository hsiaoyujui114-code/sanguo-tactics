// 第十七輪修復：快速體驗目標一致、工事放置原因、詐敗誘敵拉不動說明、即時讀檔選中城
import { describe, expect, it, vi } from 'vitest';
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
import { SCENARIOS } from '../../data/round7';
import { applyScenario } from '../../utils/round7';
import { ensurePlayerStartingGarrison } from '../../utils/startingGarrison';
import { planQuickExperience, fortificationPlacementRule } from '../../utils/round17';
import { buildSaveData, normalizeSave } from '../../utils/saveGame';
import { buildFortification, castBattleStratagem, createBattleState, fortificationBuildError } from '../battleEngine';
import type { FactionId } from '../../types/game';

const RECOMMENDED: Record<string, string[]> = {
  wei: ['caocao', 'simayi', 'zhangliao', 'guojia', 'xuchu'],
  shu: ['liubei', 'zhugeliang', 'guanyu', 'zhangfei', 'zhaoyun'],
  wu: ['sunquan', 'zhouyu', 'luxun', 'ganning', 'taishici'],
  qun: ['lvbu', 'diaochan', 'jiaxu', 'zhangjiao', 'gaoshun'],
};

function economies(): any {
  const out: any = {};
  for (const f of ['wei', 'shu', 'wu', 'qun', 'nanman', 'neutral']) {
    out[f] = {
      faction: f, name: f, isPlayer: false, gold: 1000, food: 1200,
      troopPool: { t1_militia: 60000, t1_short_bow: 30000 },
      actionPoints: 3, maxActionPoints: 3, kills: 0, score: 0, eliminated: false,
      inventoryEquipment: [], items: {}, reputation: 70, tp: 100, techLevels: {},
    };
  }
  return out;
}

function battle() {
  const nodes = createMapNodes('standard_3k', false, 'shu');
  const node = nodes.find((n) => n.id === 'changan')!;
  const gens = createInitialGenerals('shu', false, RECOMMENDED.shu);
  const g = (id: string) => gens.find((x) => x.id === id)!;
  const wei = gens.filter((x) => x.faction === 'wei').slice(0, 2);
  const state: any = createBattleState({
    mode: 'quick', node, attackerFaction: 'shu', defenderFaction: 'wei',
    attackers: [
      { general: g('zhugeliang'), unitId: 't1_militia', troops: 20000, x: 2, y: 5 },
      { general: g('guanyu'), unitId: 't1_militia', troops: 20000, x: 2, y: 3 },
    ],
    defenders: wei.map((w, i) => ({ general: w, unitId: 't1_militia', troops: 20000, x: 5, y: 5 + i })),
    weather: 'sunny', isAutoAttacker: false, isAutoDefender: false,
  } as any);
  return state;
}

describe('第十七輪修復', () => {
  it('快速體驗 8 場：以建議勢力出戰，每場都打戰役目標城（不 fallback 換城）', () => {
    for (const sc of SCENARIOS) {
      const faction = sc.suggestedFaction as Exclude<FactionId, 'neutral'>;
      const nodes0 = createMapNodes(sc.mapPreset, false, faction);
      const gens = createInitialGenerals(faction, false, RECOMMENDED[faction]);
      const applied = applyScenario(nodes0, gens, economies(), sc.id, faction);
      const starting = ensurePlayerStartingGarrison(applied.nodes, applied.economies, faction);
      const plan = planQuickExperience(starting.nodes, applied.targetCityIds, faction);
      expect(plan, `${sc.name} 應有出兵規劃`).toBeTruthy();
      expect(plan!.isFallback, `${sc.name} 不應改打別城（notice: ${plan!.notice}）`).toBe(false);
      expect(applied.targetCityIds).toContain(plan!.target.id);
      expect(plan!.notice).toContain(plan!.target.name);
    }
    // 官渡之戰以曹魏打官渡渡口，不是長安
    const nodes0 = createMapNodes('standard_3k', false, 'wei');
    const applied = applyScenario(nodes0, createInitialGenerals('wei', false, RECOMMENDED.wei), economies(), 'guandu', 'wei');
    const plan = planQuickExperience(applied.nodes, applied.targetCityIds, 'wei');
    expect(plan!.target.name).toBe('官渡渡口');
  });

  it('快速體驗目標不可達：fallback 明寫改打哪城與原因', () => {
    // 蜀漢打官渡（舊版默默改打長安的場景）
    const nodes0 = createMapNodes('standard_3k', false, 'shu');
    const applied = applyScenario(nodes0, createInitialGenerals('shu', false, RECOMMENDED.shu), economies(), 'guandu', 'shu');
    const plan = planQuickExperience(applied.nodes, applied.targetCityIds, 'shu');
    expect(plan).toBeTruthy();
    if (plan!.isFallback) {
      expect(plan!.notice).toContain('不可達');
      expect(plan!.notice).toContain(`改從${plan!.origin.name}進攻${plan!.target.name}`);
      expect(plan!.unreachableTargetNames.length).toBeGreaterThan(0);
    }
  });

  it('工事放置：埋火球建腳下失敗給原因，陣可建腳下，斜角/有人/太遠各有原因', () => {
    const b = battle();
    const atk = b.units[0]; // (2,5)
    expect(fortificationBuildError(b, atk.id, 'fireball', atk.x, atk.y)).toContain('不能建在自己腳下');
    expect(fortificationBuildError(b, atk.id, 'fireball', atk.x, atk.y)).toContain('陣／土壘／壕溝可建腳下');
    expect(fortificationBuildError(b, atk.id, 'camp', atk.x, atk.y)).toBeNull();
    expect(fortificationBuildError(b, atk.id, 'earthwork', atk.x, atk.y)).toBeNull();
    expect(fortificationBuildError(b, atk.id, 'arrowTower', atk.x + 1, atk.y + 1)).toContain('斜角不算相鄰');
    expect(fortificationBuildError(b, atk.id, 'arrowTower', atk.x + 3, atk.y)).toContain('距離太遠');
    const ally = b.units[1]; ally.x = atk.x + 1; ally.y = atk.y;
    expect(fortificationBuildError(b, atk.id, 'fireball', ally.x, ally.y)).toContain('站著');
    // 相鄰空格真的建得起來，失敗不扣氣力不耗行動
    ally.x = 2; ally.y = 3;
    const failed = buildFortification(b, atk.id, 'fireball', atk.x, atk.y);
    expect(failed).toBe(b);
    const built = buildFortification(b, atk.id, 'fireball', atk.x + 1, atk.y);
    expect(built.fortifications).toHaveLength(1);
    expect(fortificationPlacementRule('camp')).toContain('腳下');
    expect(fortificationPlacementRule('fireball')).toContain('不能建在腳下');
  });

  it('詐敗誘敵：貼身拉不動日誌寫原因，被擋寫被誰擋，能拉就拉 2 格', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      // 貼身：施法者 (4,5) 目標 (5,5)
      const b1 = battle();
      b1.units[0].x = 4; b1.units[0].y = 5;
      b1.units[0].equippedStratagems = ['feigned_retreat'];
      b1.units[0].stamina = b1.units[0].maxStamina;
      const def1 = b1.units.find((u: any) => u.side === 'defender')!;
      def1.x = 5; def1.y = 5;
      b1.units[1].x = 0; b1.units[1].y = 0;
      b1.units[3].x = 9; b1.units[3].y = 9;
      const after1: any = castBattleStratagem(b1, b1.units[0].id, 'feigned_retreat', def1.id);
      const defAfter1 = after1.units.find((u: any) => u.id === def1.id)!;
      expect(defAfter1.x).toBe(5);
      expect(after1.logs.join()).toContain('已貼身');
      expect(after1.logs.join()).toContain('防禦 −25%');

      // 被擋：施法者 (2,5) 目標 (5,5)，中間 (4,5) 站友軍、(5,4)/(5,6) 斜向不縮短距離
      const b2 = battle();
      b2.units[0].equippedStratagems = ['feigned_retreat'];
      b2.units[0].stamina = b2.units[0].maxStamina;
      const def2 = b2.units.find((u: any) => u.side === 'defender')!;
      def2.x = 5; def2.y = 5;
      b2.units[1].x = 4; b2.units[1].y = 5; // 關羽擋在拉的路上
      b2.units[3].x = 9; b2.units[3].y = 9;
      const after2: any = castBattleStratagem(b2, b2.units[0].id, 'feigned_retreat', def2.id);
      expect(after2.logs.join()).toContain('被關羽擋住');

      // 能拉：中間沒人，目標 (5,5) 拉到 (3,5)
      const b3 = battle();
      b3.units[0].equippedStratagems = ['feigned_retreat'];
      b3.units[0].stamina = b3.units[0].maxStamina;
      const def3 = b3.units.find((u: any) => u.side === 'defender')!;
      def3.x = 5; def3.y = 5;
      b3.units[1].x = 0; b3.units[1].y = 0;
      b3.units[3].x = 9; b3.units[3].y = 9;
      const after3: any = castBattleStratagem(b3, b3.units[0].id, 'feigned_retreat', def3.id);
      const defAfter3 = after3.units.find((u: any) => u.id === def3.id)!;
      expect(defAfter3.x).toBe(3);
      expect(after3.logs.join()).toContain('被引向我方 2 格');
    } finally {
      spy.mockRestore();
    }
  });

  it('即時存檔記選中城：存讀還原 selectedNodeId，舊存檔補 null', () => {
    const data: any = buildSaveData({
      config: { roomCode: 'TEST17', mode: 'quick', maxPlayers: 6, fillWithAi: true, playerFaction: 'shu', selectedGeneralIds: [], mapPreset: 'standard_3k' } as any,
      nodes: [], generals: [], economies: economies(), turn: 1, weather: 'sunny',
      marches: [], shopSlots: [], gachaPity: 0, logs: [], relations: [], battle: null,
      selectedNodeId: 'chengdu',
    });
    const round = normalizeSave(JSON.parse(JSON.stringify(data)));
    expect(round.selectedNodeId).toBe('chengdu');
    const old: any = { ...data }; delete old.selectedNodeId;
    expect(normalizeSave(old).selectedNodeId).toBeNull();
  });

  it('接線：建議勢力出戰、工事失敗保留選取、讀檔還原選中城、SW v10', () => {
    const lobby = readSrc('../../components/Lobby.tsx');
    const app = readSrc('../../App.tsx');
    const board = readSrc('../../components/BattleBoard.tsx');
    expect(lobby).toContain('sc.suggestedFaction');
    expect(lobby).toContain('不會默默換城');
    expect(app).toContain('planQuickExperience');
    expect(app).toContain('restoredSelectedId');
    expect(app).toContain('政令點 ${restoredEcon.actionPoints}');
    expect(board).toContain('fortificationBuildError');
    expect(board).toContain('工事還選著，請再點一格');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v14');
  });
});
