// 第九輪回歸測試：2026-12-12 線上實測剩下的 4 個問題。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import { nearestOwnedCityId, settleTransfers } from '../../utils/transfer';
import { evaluateAchievements, makeReplaySteps, mergeAchievementProgress } from '../../utils/round7';
import { createBattleState, resolveFullAutoBattle } from '../battleEngine';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

describe('問題1：大亂鬥自動結算不消失', () => {
  it('自動結算產生完整戰果（勝負／損失／finished），不是空結算', () => {
    const nodes = createMapNodes('standard_3k', true, 'shu');
    const node = nodes.find((n) => n.id === 'jiange') ?? nodes[0];
    const gens = createInitialGenerals('shu', false, ['liubei', 'guanyu', 'zhangfei', 'zhaoyun', 'zhugeliang']);
    const battle = createBattleState({
      mode: 'battle_royale',
      node: { ...node, owner: 'neutral' },
      attackerFaction: 'shu',
      defenderFaction: 'neutral',
      attackers: [
        { general: gens.find((g) => g.id === 'liubei')!, unitId: 't1_militia', troops: 9000, formation: 'yulin' },
        { general: gens.find((g) => g.id === 'guanyu')!, unitId: 't1_militia', troops: 5000, formation: 'yulin' },
      ],
      defenders: [{ general: gens.find((g) => g.id === 'zhangfei')!, unitId: 't1_militia', troops: 12000, formation: 'yulin' }],
      weather: 'sunny',
      isAutoAttacker: false,
      isAutoDefender: true,
      originNodeId: 'chengdu',
    });
    const resolved = resolveFullAutoBattle(battle);
    expect(resolved.finished).toBe(true);
    expect(resolved.winner).not.toBeNull();
    expect(resolved.summary).toBeDefined();
    expect((resolved.summary?.attackerLosses ?? 0) + (resolved.summary?.defenderLosses ?? 0)).toBeGreaterThan(0);
    expect(resolved.logs.length).toBeGreaterThan(1);
  });

  it('結算只關自己那場、行軍排隊、警報延後、戰果視窗存在', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain('setBattle((prev) => (prev && prev.id === finalBattle.id ? null : prev))');
    expect(app).not.toContain('    setBattle(null);\n  };\n\n  // ===== BATTLE ROYALE');
    expect(app).toContain('remaining.push({ ...m, arriveTimeMs: now + 3000 })');
    expect(app).toContain('玩家戰鬥進行中，來襲警報先延後');
    const board = readSrc('../../components/BattleBoard.tsx');
    expect(board).toContain('battle-result-banner');
    expect(board).toContain('確認戰果並返回大地圖');
  });

  it('攻城行軍抵達敵城不先進駐、不加兵進敵城守軍', () => {
    const nodes = createMapNodes('standard_3k', true, 'shu');
    const gens = createInitialGenerals('shu', false, ['liubei']);
    const liu = gens.find((g) => g.id === 'liubei')!;
    const marching = {
      ...liu,
      cityId: 'chengdu',
      transfer: {
        fromCityId: 'chengdu',
        toCityId: 'jiange',
        path: ['chengdu', 'jiange'],
        arriveAtMs: 1000,
        unitId: 't1_militia',
        troops: 9000,
      },
    };
    const enemyNodes = nodes.map((n) => (n.id === 'jiange' ? { ...n, owner: 'neutral' as const } : n));
    const res = settleTransfers([marching as never], 0, 2000, 'battle_royale', enemyNodes);
    expect(res.arrived).toHaveLength(0);
    expect(res.generals[0].cityId).toBe('chengdu');
    expect(res.generals[0].transfer).not.toBeNull();
    // 友城調動照常抵達
    const ownNodes = nodes.map((n) => (n.id === 'jiange' ? { ...n, owner: 'shu' as const } : n));
    const res2 = settleTransfers([marching as never], 0, 2000, 'battle_royale', ownNodes);
    expect(res2.arrived).toHaveLength(1);
    expect(res2.generals[0].cityId).toBe('jiange');
  });
});

describe('問題2：戰敗倖存武將撤回最近己城', () => {
  it('nearestOwnedCityId 沿道路找最近己城，無己城回 null', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    // 夷陵被魏攻下，蜀最近己城不應是夷陵本身
    const after = nodes.map((n) =>
      n.id === 'yiling' ? { ...n, owner: 'wei' as const } : n
    );
    const retreat = nearestOwnedCityId(after, 'yiling', 'shu');
    expect(retreat).not.toBeNull();
    expect(retreat).not.toBe('yiling');
    expect(after.find((n) => n.id === retreat)?.owner).toBe('shu');
    const none = nearestOwnedCityId(
      after.map((n) => ({ ...n, owner: 'wei' as const })),
      'yiling',
      'shu'
    );
    expect(none).toBeNull();
  });

  it('App 結算有撤退與被俘明確顯示', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain('守城戰敗，撤回');
    expect(app).toContain('關押於${finalBattle.targetNodeName}');
    expect(app).toContain('capturedGenerals={generals.filter');
    const panel = readSrc('../../components/GeneralsPanel.tsx');
    expect(panel).toContain('我方被俘武將');
  });
});

describe('問題3：音樂開啟首次點擊自動啟用', () => {
  it('sound 有 unlock／playing 判定，未啟動不排音；App 有點擊監聽', () => {
    const sound = readSrc('../../utils/sound.ts');
    expect(sound).toContain('export async function unlockAudioAndBgm');
    expect(sound).toContain('export function isBgmPlaying');
    expect(sound).toContain("if (ac.state !== 'running')");
    const app = readSrc('../../App.tsx');
    expect(app).toContain("window.addEventListener('pointerdown', unlock)");
    expect(app).toContain('bgmAudible={bgmAudible}');
    const panel = readSrc('../../components/Round7Panel.tsx');
    expect(panel).toContain('點一下畫面任何地方就會開始播放');
  });
});

describe('問題4：小瑕疵', () => {
  it('回放步驟帶 generalId／faction／地形，棋盤顯示頭像與城牆', () => {
    const steps = makeReplaySteps({
      turn: 2,
      logs: ['開戰'],
      units: [
        { id: 'u1', generalId: 'liubei', faction: 'shu', generalName: '劉備', side: 'attacker', x: 1, y: 1, troops: 9000, morale: 90 },
      ],
      gateHp: 16000,
      wallHp: 34000,
      gridSize: 10,
      isSiege: true,
      terrain: Array.from({ length: 10 }, () => Array.from({ length: 10 }, (_, x) => (x === 6 ? 'wall' : 'plain'))),
      maxGateHp: 20000,
      maxWallHp: 40000,
    });
    expect(steps[0].units[0].generalId).toBe('liubei');
    expect(steps[0].units[0].faction).toBe('shu');
    expect(steps[0].terrain?.[0][6]).toBe('wall');
    const viewer = readSrc('../../components/ReplayViewer.tsx');
    expect(viewer).toContain('GeneralAvatar');
    expect(viewer).toContain('replay-wall');
  });

  it('成就跨局累計：單挑 1/5 新局不歸零、已解鎖不退回', () => {
    const saved = evaluateAchievements({
      generalsOwned: 5, citiesOwned: 4, totalCities: 19, duelsWon: 1, siegesWon: 0, kills: 0,
    });
    const fresh = evaluateAchievements({
      generalsOwned: 5, citiesOwned: 4, totalCities: 19, duelsWon: 0, siegesWon: 0, kills: 0,
    });
    const merged = mergeAchievementProgress(fresh, saved);
    expect(merged.find((a) => a.id === 'duels_5')?.progress).toBe(1);
    const app = readSrc('../../App.tsx');
    expect(app).toContain('mergeAchievementProgress(evaluateAchievements({');
  });

  it('背叛只對真盟友：停戰不算', () => {
    const app = readSrc('../../App.tsx');
    expect(app).toContain("allyName={(() => { const r = relations.find((x) => x.status === 'ally' &&");
    expect(app).not.toContain("allyName={(() => { const r = relations.find((x) => (x.status === 'ally' || x.status === 'truce')");
    expect(app).toContain('目前沒有真盟友（停戰不算盟約），不能背叛');
    const panel = readSrc('../../components/Round7Panel.tsx');
    expect(panel).toContain('背叛盟友{allyName ? `（${allyName}）` : \'（無盟友）\'}');
    expect(panel).toContain('停戰不算盟約');
  });
});
