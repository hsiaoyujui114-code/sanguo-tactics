// 第十八輪：快速遊玩 1對1/2對2、Firebase 連線骨架、玩家計數、排行榜防亂填。
// config 仍 null：連線函式必須誠實回未設定，不假裝成功、不給假數字。
import { describe, expect, it } from 'vitest';
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { dirname, join } from 'node:path';
// @ts-ignore
import { fileURLToPath } from 'node:url';
import { createInitialGenerals, getFactionSeeds } from '../../data/generals';
import { endBattleSideTurn } from '../battleEngine';
import {
  createQuickPlayBattle, defaultQuickLoadout, generalsPerPlayer, generateRoomCode,
  isValidRoomCode, normalizeRoomCode, opponentPresence, pickMatchCandidates,
  quickPlayScore, registerPlayerId, sanitizeQuickPlayConfig, validateScoreSubmission,
  type MatchQueueEntry,
} from '../../utils/round18';
import {
  createOnlineRoom, getPlayerCount, joinOnlineRoom, onlineStatusText, quickMatch,
  registerPlayerAndCount,
} from '../../utils/firebaseOnline';
import { submitQuickPlayScore } from '../../utils/leaderboard';
import { isCloudConfigured } from '../../utils/cloudSave';
import type { QuickPlayConfig } from '../../types/game';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

function cfg(patch: Partial<QuickPlayConfig> = {}): QuickPlayConfig {
  return sanitizeQuickPlayConfig({
    teamSize: 1, battleKind: 'field', mapSize: 'small', maxTurns: 8,
    playerFaction: 'shu', enemyFaction: 'wei',
    loadout: defaultQuickLoadout(getFactionSeeds('shu').slice(0, 3).map((g) => g.id), 'field'),
    items: { herb: 2, wine: 1, clear: 1 }, opponent: 'ai', playerName: 'Alan',
    ...patch,
  });
}

describe('第十八輪快速遊玩設定與配裝', () => {
  it('1對1每人3將、2對2每人2將；回合夾4~15、敵我勢力不同、配裝去重截斷', () => {
    expect(generalsPerPlayer(1)).toBe(3);
    expect(generalsPerPlayer(2)).toBe(2);
    const c = cfg({ maxTurns: 99, enemyFaction: 'shu' });
    expect(c.maxTurns).toBe(15);
    expect(c.enemyFaction).not.toBe('shu');
    const dup = sanitizeQuickPlayConfig({
      teamSize: 2, loadout: [
        { generalId: 'liubei', unitId: 't1_light_cav' },
        { generalId: 'liubei', unitId: 't1_light_cav' },
        { generalId: 'guanyu', unitId: '不存在的兵種' },
        { generalId: 'zhangfei', unitId: 't1_militia' },
      ],
    });
    expect(dup.loadout).toHaveLength(2);
    expect(dup.loadout[1].unitId).not.toBe('不存在的兵種');
  });

  it('房間碼6碼、normalize、驗證', () => {
    expect(generateRoomCode(() => 0)).toHaveLength(6);
    expect(normalizeRoomCode(' ab-c123 ')).toBe('ABC123');
    expect(isValidRoomCode('ABC123')).toBe(true);
    expect(isValidRoomCode('AB1')).toBe(false);
  });

  it('玩家計數同帳戶不重複', () => {
    const first = registerPlayerId([], 'uid-a');
    expect(first).toMatchObject({ isNew: true, count: 1 });
    const again = registerPlayerId(first.ids, 'uid-a');
    expect(again).toMatchObject({ isNew: false, count: 1 });
    const second = registerPlayerId(again.ids, 'uid-b');
    expect(second).toMatchObject({ isNew: true, count: 2 });
  });

  it('快速配對只挑同條件等待中未過期、最早先配', () => {
    const me: MatchQueueEntry = { uid: 'me', teamSize: 1, battleKind: 'field', mapSize: 'small', maxTurns: 8, status: 'waiting', createdAtMs: 1000 };
    const queue: MatchQueueEntry[] = [
      { ...me, uid: 'old', createdAtMs: 1000 - 999_999 },
      { ...me, uid: 'wrong-kind', battleKind: 'siege', createdAtMs: 900 },
      { ...me, uid: 'matched', status: 'matched', createdAtMs: 900 },
      { ...me, uid: 'later', createdAtMs: 950 },
      { ...me, uid: 'earlier', createdAtMs: 900 },
    ];
    expect(pickMatchCandidates(queue, me, 1000, 1).map((e) => e.uid)).toEqual(['earlier']);
  });

  it('對手離開與心跳逾時提示判定', () => {
    const res = opponentPresence([
      { uid: 'me', name: '我', status: 'playing', lastSeenMs: 100_000 },
      { uid: 'a', name: '阿明', status: 'left', lastSeenMs: 0 },
      { uid: 'b', name: '小華', status: 'playing', lastSeenMs: 0 },
    ], 'me', 100_000);
    expect(res.leftNames).toEqual(['阿明']);
    expect(res.staleNames).toEqual(['小華']);
  });

  it('計分上限2000、送分防亂填', () => {
    expect(validateScoreSubmission({ score: 1500, turns: 8, mode: 'quick1v1' }).ok).toBe(true);
    expect(validateScoreSubmission({ score: 99999, turns: 8, mode: 'quick1v1' }).ok).toBe(false);
    expect(validateScoreSubmission({ score: -1, turns: 8, mode: 'quick1v1' }).ok).toBe(false);
    expect(validateScoreSubmission({ score: 100, turns: 99999, mode: 'campaign' }).ok).toBe(false);
  });
});

describe('第十八輪快速遊玩開戰（打AI）', () => {
  it('1對1野戰小地圖：雙方各3將、武器道具帶入、敵方AI、回合上限', () => {
    const generals = createInitialGenerals('shu', false, []);
    const loadout = defaultQuickLoadout(getFactionSeeds('shu').slice(0, 3).map((g) => g.id), 'field');
    loadout[0] = { ...loadout[0], weaponId: 'qinglong', horseId: 'chitu' };
    const battle = createQuickPlayBattle(cfg({ loadout }), generals);
    expect(battle.gridSize).toBe(8);
    expect(battle.isNaval).toBe(false);
    expect(battle.units.filter((u) => u.side === 'attacker')).toHaveLength(3);
    expect(battle.units.filter((u) => u.side === 'defender')).toHaveLength(3);
    expect(battle.isAutoDefender).toBe(true);
    expect(battle.isAutoAttacker).toBe(false);
    expect(battle.quickPlay).toMatchObject({ teamSize: 1, maxTurns: 8, playerSide: 'attacker' });
    expect(battle.units.find((u) => u.generalId === loadout[0].generalId)?.equipment.weapon).toBe('qinglong');
    expect(battle.items?.attacker?.herb).toBe(2);
    expect(quickPlayScore({ ...battle, winner: 'attacker', finished: true }, 'attacker')).toBeGreaterThan(1000);
  });

  it('2對2攻城標準地圖：每方4將（隊友AI補位）、城門城牆、10x10', () => {
    const generals = createInitialGenerals('shu', false, []);
    const battle = createQuickPlayBattle(cfg({
      teamSize: 2, battleKind: 'siege', mapSize: 'standard', maxTurns: 6,
      loadout: defaultQuickLoadout(getFactionSeeds('shu').slice(0, 2).map((g) => g.id), 'siege'),
    }), generals);
    expect(battle.gridSize).toBe(10);
    expect(battle.isSiege).toBe(true);
    expect(battle.gateHp).toBe(24000);
    expect(battle.units.filter((u) => u.side === 'attacker')).toHaveLength(4);
    expect(battle.units.filter((u) => u.side === 'defender')).toHaveLength(4);
  });

  it('水戰：河川地形與水軍配裝', () => {
    const generals = createInitialGenerals('wu', false, []);
    const battle = createQuickPlayBattle(cfg({
      battleKind: 'naval', playerFaction: 'wu', enemyFaction: 'wei',
      loadout: defaultQuickLoadout(getFactionSeeds('wu').slice(0, 3).map((g) => g.id), 'naval'),
    }), generals);
    expect(battle.isNaval).toBe(true);
    expect(battle.terrain.flat()).toContain('water');
  });

  it('回合上限到以剩餘兵力判定結束', () => {
    const generals = createInitialGenerals('shu', false, []);
    let battle = createQuickPlayBattle(cfg({ maxTurns: 4 }), generals);
    // 攻方兵力明顯較多，推過上限應判攻方勝
    battle = { ...battle, turn: 5 };
    battle.units = battle.units.map((u) => u.side === 'defender' ? { ...u, troops: 100 } : u);
    const ended = endBattleSideTurn(battle);
    expect(ended.finished).toBe(true);
    expect(ended.winner).toBe('attacker');
    expect(ended.logs.join('')).toContain('回合上限');
  });

  it('連線組隊：房間各玩家配裝組兩隊，缺人AI補位，兩邊都不自動打', () => {
    const generals = createInitialGenerals('shu', false, []);
    const shu = getFactionSeeds('shu').slice(0, 3).map((g) => g.id);
    const wei = getFactionSeeds('wei').slice(0, 3).map((g) => g.id);
    const battle = createQuickPlayBattle(cfg({
      opponent: 'online', roomCode: 'ABC123', onlineUid: 'uid-me', onlineSide: 'defender',
      onlinePlayers: [
        { uid: 'uid-host', name: '房主', side: 'attacker', slot: 0, faction: 'wei', loadout: defaultQuickLoadout(wei, 'field'), items: {} },
        { uid: 'uid-me', name: 'Alan', side: 'defender', slot: 1, faction: 'shu', loadout: defaultQuickLoadout(shu, 'field'), items: { herb: 1 } },
      ],
    }), generals);
    expect(battle.isAutoAttacker).toBe(false);
    expect(battle.isAutoDefender).toBe(false);
    expect(battle.quickPlay?.playerSide).toBe('defender');
    expect(battle.units.filter((u) => u.side === 'defender').map((u) => u.generalId)).toEqual(shu);
  });
});

describe('第十八輪 Firebase 未設定誠實回報', () => {
  it('config仍null，連線/配對一律ok:false含後台尚未設定（計數排行榜已改Cloudflare）', async () => {
    expect(isCloudConfigured()).toBe(false);
    expect(onlineStatusText()).toContain('後台尚未設定');
    for (const res of [
      await registerPlayerAndCount('Alan'),
      await getPlayerCount(),
      await createOnlineRoom(cfg({ opponent: 'online' })),
      await joinOnlineRoom('ABC123', cfg({ opponent: 'online' })),
      await quickMatch(cfg({ opponent: 'online' })),
    ]) {
      expect(res.ok).toBe(false);
      expect(res.reason).toContain('尚未設定');
    }
  });

  it('接線：大廳快速遊玩入口、App同步結算、設定文件含匿名/授權網域/規則、sw v11', () => {
    const lobby = readSrc('../../components/Lobby.tsx');
    const modal = readSrc('../../components/QuickPlayModal.tsx');
    const app = readSrc('../../App.tsx');
    const setup = readSrc('../../../FIREBASE_SETUP.md');
    expect(lobby).toContain('快速遊玩（1對1／2對2連線）');
    expect(modal).toContain('房間碼邀請');
    expect(modal).toContain('快速配對');
    expect(modal).toContain('AI 補位先開打');
    expect(modal).toContain('同編號只算一次');
    expect(app).toContain('publishRoomBattle');
    expect(app).toContain('subscribeOnlineRoom');
    expect(app).toContain('submitQuickPlayScore');
    expect(setup).toContain('匿名');
    expect(setup).toContain('hsiaoyujui114-code.github.io');
    expect(setup).toContain('match /rooms/{code}');
    expect(setup).toContain('match /players/{uid}');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v14');
    expect(readSrc('../../cloud-config.ts')).toContain('= null');
  });
});
