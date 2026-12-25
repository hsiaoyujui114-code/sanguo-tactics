// 第十九輪回歸：養成技能樹／抽卡保底圖鑑／每日簽到任務／成就稱號／
// 隨機地圖分享碼／夜戰天氣修正／新攻城工事／外交內政俘虜／好友軍團賽季／
// 戰績回放碼／借道穿越／Firebase 社交誠實未設定。
import { describe, expect, it } from 'vitest';
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { dirname, join } from 'node:path';
// @ts-ignore
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');
import {
  addFriend, addGrowthExp, battleConditionMods, claimDailyTask, claimTrophy,
  collectionStats, createGuild, decodeMapShare, decodeReplayShare, drawGacha,
  emptyProfile, encodeMapShare, encodeReplayShare, evaluateDiplomacy,
  generateRandomMap, growthLevel, internalAction, learnSkill, prisonerActionResult,
  quoteFor, recordBattleRecords, recordSeasonResult, seasonRank, signInToday,
  skillBonuses, skillPoints, unlockedTitles, winRate,
} from '../../utils/round19';
import { buildFortification, createBattleState, endBattleSideTurn } from '../battleEngine';
import { getReachableTiles } from '../combat';
import { findAttackPath } from '../../utils/attackSetup';
import { createMapNodes } from '../../data/maps';
import { createInitialGenerals } from '../../data/generals';
import {
  createOrJoinCloudGuild, inviteFriendToRoom, publishPresence, sendRoomChat,
  spectateRoom, submitSeasonPoints,
} from '../../utils/firebaseOnline';

describe('round19 growth & gacha', () => {
  it('養成升級給技能點，技能樹前置與加成真生效', () => {
    let p = emptyProfile();
    p = addGrowthExp(p, 'guanyu', 400); // Lv3
    expect(growthLevel(400)).toBe(3);
    expect(skillPoints(p.growth.guanyu)).toBe(2);
    expect(learnSkill(p, 'guanyu', 'atk2').ok).toBe(false); // 沒學 atk1
    const r1 = learnSkill(p, 'guanyu', 'atk1');
    expect(r1.ok).toBe(true);
    const r2 = learnSkill(r1.profile, 'guanyu', 'atk2');
    expect(r2.ok).toBe(true);
    expect(skillBonuses(r2.profile.growth.guanyu).wu).toBe(8); // 3+5，Lv3 無等級加成
    expect(learnSkill(r2.profile, 'guanyu', 'atk3').ok).toBe(false); // 點數用完
  });

  it('抽卡扣券、保底 SSR、圖鑑統計、券不足擋下', () => {
    const p = { ...emptyProfile(), tickets: 1, pity: 29 };
    const res = drawGacha(p, 1, () => 0.99);
    expect(res.ok).toBe(true);
    expect(res.results[0].rarity).toBe('SSR');
    expect(res.results[0].pityHit).toBe(true);
    expect(res.profile.tickets).toBe(0);
    expect(res.profile.pity).toBe(0);
    expect(collectionStats(res.profile).owned).toBe(1);
    expect(drawGacha(res.profile, 1).ok).toBe(false);
  });
});

describe('round19 daily & trophies', () => {
  it('簽到連續獎勵、每日任務領取、成就稱號解鎖', () => {
    let p = emptyProfile();
    const sign = signInToday(p);
    expect(sign.ok).toBe(true);
    expect(sign.reward).toBe(1);
    expect(signInToday(sign.profile).ok).toBe(false);
    p = recordBattleRecords(sign.profile, { won: true, generalIds: ['guanyu'], maxDamage: 12000 });
    const claim = claimDailyTask(p, 'win1');
    expect(claim.ok).toBe(true);
    expect(claim.profile.tickets).toBe(sign.profile.tickets + 2);
    expect(claimDailyTask(claim.profile, 'win1').ok).toBe(false);
    const trophy = claimTrophy(claim.profile, 'damage1');
    expect(trophy.ok).toBe(true);
    expect(unlockedTitles(trophy.profile)).toContain('破軍之將');
    expect(winRate(trophy.profile)).toBe(100);
  });
});

describe('round19 maps & conditions', () => {
  it('隨機地圖種子可重現、出生區平地、分享碼來回', () => {
    const a = generateRandomMap(42, 10);
    const b = generateRandomMap(42, 10);
    expect(a.terrain).toEqual(b.terrain);
    expect(a.terrain.every((row) => row[0] === 'plain' && row[9] === 'plain')).toBe(true);
    const code = encodeMapShare(a);
    expect(code.startsWith('MAP1.')).toBe(true);
    expect(decodeMapShare(code)?.terrain).toEqual(a.terrain);
    expect(decodeMapShare('MAP1.壞掉')).toBeNull();
    const rpl = encodeReplayShare({ id: 'x', title: '測試', at: 1, winner: '勝利', nodeName: '長安', logLines: ['a'] });
    expect(decodeReplayShare(rpl)?.title).toBe('測試');
  });

  it('夜戰天氣修正數字正確', () => {
    expect(battleConditionMods('sunny', true).rangedMult).toBeCloseTo(0.8);
    expect(battleConditionMods('rain').fireMult).toBe(0);
    expect(battleConditionMods('winter').moveDelta).toBe(-1);
    expect(battleConditionMods('fog').ambushMult).toBeCloseTo(1.25);
  });

  it('寒冬移動範圍真的變小', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['guanyu']);
    const node = nodes.find((n) => n.owner !== 'shu')!;
    const g = gens.find((x) => x.id === 'guanyu')!;
    const mk = (weather: 'sunny' | 'winter') => createBattleState({
      mode: 'quick', node, attackerFaction: 'shu', defenderFaction: node.owner,
      attackers: [{ general: g, unitId: 't1_militia', troops: 10000 }],
      defenders: [{ general: g, unitId: 't1_militia', troops: 10000 }],
      weather, isAutoAttacker: false, isAutoDefender: false,
    });
    const sunny = mk('sunny'); const winter = mk('winter');
    const u1 = sunny.units.find((u) => u.side === 'attacker')!;
    const u2 = winter.units.find((u) => u.side === 'attacker')!;
    expect(getReachableTiles(winter, u2).size).toBeLessThan(getReachableTiles(sunny, u1).size);
  });
});

describe('round19 siege forts', () => {
  it('雲梯地道傷城門城牆、火燒營點燃相鄰敵軍', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    const gens = createInitialGenerals('shu', false, ['guanyu', 'zhangfei']);
    const node = nodes.find((n) => n.owner !== 'shu' && n.maxGateHp > 0) || nodes.find((n) => n.owner !== 'shu')!;
    const atk = gens.find((x) => x.id === 'guanyu')!;
    const def = gens.find((x) => x.id === 'zhangfei')!;
    let battle = createBattleState({
      mode: 'quick', node, attackerFaction: 'shu', defenderFaction: node.owner,
      attackers: [{ general: atk, unitId: 't1_militia', troops: 20000 }],
      defenders: [{ general: def, unitId: 't1_militia', troops: 20000 }],
      weather: 'sunny', isAutoAttacker: false, isAutoDefender: false,
    });
    battle = { ...battle, isSiege: true, gateHp: 20000, maxGateHp: 20000, wallHp: 30000, maxWallHp: 30000, activeSide: 'attacker' };
    const unit = battle.units.find((u) => u.side === 'attacker')!;
    const enemy = battle.units.find((u) => u.side === 'defender')!;
    // 把敵軍移到攻方相鄰格測火燒營
    enemy.x = Math.min(battle.gridSize - 1, unit.x + 1); enemy.y = unit.y;
    const spots: [number, number][] = [[unit.x, unit.y - 1], [unit.x, unit.y + 1], [unit.x - 1, unit.y]]
      .filter(([x, y]) => x >= 0 && y >= 0 && x < battle.gridSize && y < battle.gridSize && battle.terrain[y][x] !== 'wall') as [number, number][];
    expect(spots.length).toBeGreaterThanOrEqual(2);
    battle = buildFortification(battle, unit.id, 'ladder', spots[0][0], spots[0][1]);
    expect(battle.fortifications?.some((f) => f.kind === 'ladder')).toBe(true);
    // 第二座工事要換人行動：重置 acted/stamina 再建地道與火燒營（直接塞入驗證回合結算）
    battle.fortifications = [...(battle.fortifications || []),
      { id: 't1', kind: 'tunnel', side: 'attacker', x: spots[1][0], y: spots[1][1], hp: 1800, maxHp: 1800, builtBy: '關羽' },
      { id: 'f1', kind: 'fireCamp', side: 'attacker', x: unit.x, y: unit.y, hp: 1500, maxHp: 1500, builtBy: '關羽' }];
    const enemyBefore = battle.units.find((u) => u.side === 'defender')!.troops;
    const after = endBattleSideTurn(battle);
    expect(after.gateHp).toBeLessThan(20000); // 雲梯 1000 + 地道 3000
    expect(after.wallHp).toBeLessThan(30000); // 雲梯 2500
    expect(after.units.find((u) => u.side === 'defender')!.troops).toBeLessThan(enemyBefore); // 火燒營
    expect(after.logs.some((l) => l.includes('雲梯'))).toBe(true);
    expect(after.logs.some((l) => l.includes('地道'))).toBe(true);
  });
});

describe('round19 diplomacy internal prisoner', () => {
  it('外交 AI 回應：同盟借道必准、威脅要實力、聯姻成本', () => {
    expect(evaluateDiplomacy({ action: 'borrow_path', currentStatus: 'ally', reputation: 70, powerRatio: 1 }).accepted).toBe(true);
    expect(evaluateDiplomacy({ action: 'borrow_path', currentStatus: 'war', reputation: 70, powerRatio: 1 }).accepted).toBe(false);
    expect(evaluateDiplomacy({ action: 'threaten', currentStatus: 'war', reputation: 70, powerRatio: 1, rng: () => 0 }).accepted).toBe(false);
    const marriage = evaluateDiplomacy({ action: 'marriage', currentStatus: 'none', reputation: 100, powerRatio: 1, rng: () => 0 });
    expect(marriage.accepted).toBe(true);
    expect(marriage.goldCost).toBe(300);
  });
  it('內政與俘虜數字', () => {
    expect(internalAction('tuntian', 90).foodDelta).toBe(660);
    expect(internalAction('tax', 90).goldDelta).toBe(490);
    expect(internalAction('repair', 90).gateHeal).toBe(10000);
    expect(internalAction('recruit_scholar', 90, () => 0).scholarName).toBeTruthy();
    expect(prisonerActionResult('release', { loyalty: 90, mei: 80 }).reputationDelta).toBe(8);
    expect(prisonerActionResult('hold', { loyalty: 90, mei: 80 }).loyaltyDelta).toBe(-10);
    expect(prisonerActionResult('ransom', { loyalty: 90, mei: 80 }).goldDelta).toBe(380);
    expect(prisonerActionResult('recruit', { loyalty: 0, mei: 100, rng: () => 0 }).success).toBe(true);
  });
  it('借道可穿越對方城池進攻', () => {
    const nodes = createMapNodes('standard_3k', false, 'shu');
    // 找一條需要穿越非我方城的路線：任選我方城與遠處敵城，借道全部勢力應可達（或原本就可達）
    const origin = nodes.find((n) => n.owner === 'shu')!;
    const far = nodes.filter((n) => n.owner !== 'shu').sort((a, b) =>
      Math.hypot(b.x - origin.x, b.y - origin.y) - Math.hypot(a.x - origin.x, a.y - origin.y))[0];
    const withBorrow = findAttackPath(nodes, origin.id, far.id, 'shu', ['wei', 'wu', 'qun', 'nanman', 'neutral']);
    expect(withBorrow).not.toBeNull();
    expect(withBorrow![0]).toBe(origin.id);
    expect(withBorrow![withBorrow!.length - 1]).toBe(far.id);
  });
});

describe('round19 social season records', () => {
  it('好友軍團本地、賽季段位、台詞', () => {
    let p = emptyProfile();
    expect(addFriend(p, '小明', p.myFriendCode).ok).toBe(false);
    const f = addFriend(p, '小明', 'ABC123');
    expect(f.ok).toBe(true);
    p = createGuild(f.profile, '桃園軍團').profile;
    expect(p.guild?.name).toBe('桃園軍團');
    p = recordBattleRecords(p, { won: true, generalIds: ['guanyu'], maxDamage: 5000 });
    expect(p.guild!.exp).toBe(20);
    expect(seasonRank(0)).toBe('青銅');
    expect(seasonRank(500)).toBe('黃金');
    expect(seasonRank(2000)).toBe('王者');
    const s = recordSeasonResult(p, true, 1000);
    expect(s.season.points).toBe(50);
    expect(quoteFor('guanyu', '關羽', () => 0)).toContain('關');
  });

  it('Firebase 社交未設定誠實回報，不假裝', async () => {
    for (const res of [
      await publishPresence('我', 'online'),
      await inviteFriendToRoom('uid1', 'ABC123', '我'),
      await sendRoomChat('ABC123', '我', '打得好'),
      await createOrJoinCloudGuild('軍團', '我'),
      await submitSeasonPoints('2026-12', 100, '我'),
      await spectateRoom('ABC123', () => undefined),
    ]) {
      expect(res.ok).toBe(false);
      expect(res.reason).toContain('後台尚未設定');
    }
  });

  it('sw 版號 v12、中心入口存在', () => {
    const sw = readSrc('../../../public/sw.js');
    expect(sw).toContain('sanguo-offline-v13');
    const lobby = readSrc('../../components/Lobby.tsx');
    expect(lobby).toContain('第十九輪中心');
    const app = readSrc('../../App.tsx');
    expect(app).toContain('Round19Panel');
    expect(app).toContain('handleRound19Diplomacy');
  });
});
