// 第十八輪：快速遊玩 1對1／2對2（不同機 Firebase 連線，AI 補位）。
// 純邏輯放這裡可單元測試；Firestore 存取在 firebaseOnline.ts。
// 誠實原則：config 仍 null 時連線函式一律回未設定，絕不假裝連線成功或假數字。
import { createBattleState, type BattleArmyMember} from '../engine/battleEngine';
import { EQUIPMENT_MAP} from '../data/equipment';
import { UNIT_MAP} from '../data/units';
import type {
BattleState, FactionId, General, MapNode, QuickBattleKind, QuickLoadoutSlot, QuickPlayConfig,
} from '../types/game';

export const QUICK_BATTLE_KINDS: { id: QuickBattleKind; name: string; desc: string}[] = [
{ id: 'siege', name: '攻城戰', desc: '攻方破城門城牆或殲滅守軍'},
{ id: 'field', name: '野戰', desc: '平原樹林山地，殲滅敵軍'},
{ id: 'naval', name: '水戰', desc: '河川水域，水軍與火船優勢'},
];

/** 每位真人玩家帶幾位武將：1對1 每人 3 將，2對2 每人 2 將（每方共 4 將）。 */
export function generalsPerPlayer(teamSize: 1 | 2): number {
return teamSize === 1? 3: 2;
}

export function defaultQuickLoadout(generalIds: string[], battleKind: QuickBattleKind): QuickLoadoutSlot[] {
const units = battleKind === 'naval'
? ['t1_mengchong', 't2_louchuan', 't1_mengchong']
: battleKind === 'siege'
? ['t2_siege_ram', 't1_light_cav', 't2_crossbow']
: ['t1_light_cav', 't2_heavy_spear', 't2_crossbow'];
return generalIds.map((generalId, i) => ({ generalId, unitId: units[i % units.length]}));
}

function cleanItems(input: unknown): Record<string, number> {
const out: Record<string, number> = {};
if (input && typeof input === 'object') {
for (const id of ['herb', 'wine', 'clear']) {
const n = Math.floor(Number((input as Record<string, unknown>)[id]));
out[id] = Number.isFinite(n)? Math.max(0, Math.min(5, n)): 0;
}
}
return out;
}

export function sanitizeQuickPlayConfig(input: Partial<QuickPlayConfig> | null | undefined): QuickPlayConfig {
const teamSize = input?.teamSize === 2? 2: 1;
const battleKind: QuickBattleKind =
input?.battleKind === 'field' || input?.battleKind === 'naval'? input.battleKind: 'siege';
const factions = ['wei', 'shu', 'wu', 'qun', 'nanman'] as const;
const playerFaction = factions.includes(input?.playerFaction as never)? input!.playerFaction!: 'shu';
let enemyFaction = factions.includes(input?.enemyFaction as never)? input!.enemyFaction!: 'wei';
if (enemyFaction === playerFaction) enemyFaction = playerFaction === 'wei'? 'shu': 'wei';
const per = generalsPerPlayer(teamSize);
const rawLoadout = Array.isArray(input?.loadout)? input!.loadout: [];
const seen = new Set<string>();
const loadout: QuickLoadoutSlot[] = [];
for (const slot of rawLoadout) {
if (!slot || typeof slot.generalId!== 'string' || seen.has(slot.generalId)) continue;
seen.add(slot.generalId);
const unitId = UNIT_MAP[slot.unitId]? slot.unitId: defaultQuickLoadout(['x'], battleKind)[0].unitId;
const cleanEq = (id: unknown, kind: string) =>
typeof id === 'string' && EQUIPMENT_MAP[id]?.slot === kind? id: undefined;
loadout.push({
generalId: slot.generalId,
unitId,
weaponId: cleanEq(slot.weaponId, 'weapon'),
horseId: cleanEq(slot.horseId, 'horse'),
bookId: cleanEq(slot.bookId, 'book'),
});
if (loadout.length >= per) break;
}
const maxTurnsRaw = Math.floor(Number(input?.maxTurns));
return {
teamSize,
battleKind,
mapSize: input?.mapSize === 'small'? 'small': 'standard',
maxTurns: Number.isFinite(maxTurnsRaw)? Math.max(4, Math.min(15, maxTurnsRaw)): 8,
playerFaction,
enemyFaction,
loadout,
items: cleanItems(input?.items?? { herb: 2, wine: 1, clear: 1}),
opponent: input?.opponent === 'online'? 'online': 'ai',
playerName: String(input?.playerName?? '').trim().slice(0, 16) || undefined,
roomCode: input?.roomCode? normalizeRoomCode(input.roomCode): undefined,
onlineUid: input?.onlineUid,
onlineSide: input?.onlineSide === 'defender'? 'defender': input?.onlineSide === 'attacker'? 'attacker': undefined,
opponentName: input?.opponentName,
initialBattle: input?.initialBattle,
onlinePlayers: input?.onlinePlayers,
};
}

// ---------- 房間碼 ----------
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateRoomCode(random: () => number = Math.random): string {
let code = '';
for (let i = 0; i < 6; i++) code += ROOM_CHARS[Math.floor(random() * ROOM_CHARS.length) % ROOM_CHARS.length];
return code;
}
export function normalizeRoomCode(code: unknown): string {
return String(code?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
export function isValidRoomCode(code: unknown): boolean {
return /^[A-Z0-9]{6}$/.test(normalizeRoomCode(code));
}

// ---------- 玩家計數（同帳戶不重複） ----------
/** 已知 uid 集合加入新 uid：回傳新集合與是否為新玩家（計數只在新玩家時 +1）。 */
export function registerPlayerId(existing: Iterable<string>, uid: string): { ids: Set<string>; isNew: boolean; count: number} {
const ids = new Set(existing);
const isNew = Boolean(uid) &&!ids.has(uid);
if (uid) ids.add(uid);
return { ids, isNew, count: ids.size};
}

// ---------- 快速配對 ----------
export interface MatchQueueEntry {
uid: string;
name?: string;
teamSize: 1 | 2;
battleKind: QuickBattleKind;
mapSize: 'small' | 'standard';
maxTurns: number;
status: 'waiting' | 'matched' | 'cancelled';
createdAtMs: number;
roomCode?: string;
}
/** 從佇列挑配對對手：同人數／戰場／地圖／回合、還在等、沒過期、不是自己，最早的先配。 */
export function pickMatchCandidates(
queue: MatchQueueEntry[], me: MatchQueueEntry, nowMs: number, needed: number,
): MatchQueueEntry[] {
return queue
.filter((e) => e.uid!== me.uid && e.status === 'waiting'
&& e.teamSize === me.teamSize && e.battleKind === me.battleKind
&& e.mapSize === me.mapSize && e.maxTurns === me.maxTurns
&& nowMs - e.createdAtMs >= 0 && nowMs - e.createdAtMs <= 120_000)
.sort((a, b) => a.createdAtMs - b.createdAtMs)
.slice(0, needed);
}

// ---------- 在線狀態／對手離開 ----------
export interface RoomPlayerPresence { uid: string; name?: string; status?: string; lastSeenMs?: number}
export function opponentPresence(
players: RoomPlayerPresence[], myUid: string, nowMs: number,
): { opponents: RoomPlayerPresence[]; leftNames: string[]; staleNames: string[]} {
const opponents = players.filter((p) => p.uid!== myUid);
const leftNames = opponents.filter((p) => p.status === 'left').map((p) => p.name || '對手');
const staleNames = opponents
.filter((p) => p.status!== 'left' && typeof p.lastSeenMs === 'number' && nowMs - p.lastSeenMs > 45_000)
.map((p) => p.name || '對手');
return { opponents, leftNames, staleNames};
}

// ---------- 快速遊玩計分（結算送分＋防亂填） ----------
export const QUICK_SCORE_MAX = 2000;
export function quickPlayScore(battle: BattleState, playerSide: 'attacker' | 'defender'): number {
const mine = battle.units.filter((u) => u.side === playerSide);
const enemy = battle.units.filter((u) => u.side!== playerSide);
const remain = mine.reduce((s, u) => s + Math.max(0, u.troops), 0);
const max = mine.reduce((s, u) => s + u.maxTroops, 0) || 1;
const kills = enemy.reduce((s, u) => s + Math.max(0, u.maxTroops - Math.max(0, u.troops)), 0);
const won = battle.winner === playerSide;
const draw = battle.winner === 'draw';
const score = (won? 1000: draw? 400: 100)
+ Math.round((remain / max) * 500)
+ Math.min(500, Math.round(kills / 100))
- Math.max(0, Math.min(battle.turn, battle.quickPlay?.maxTurns ?? battle.turn) - 1) * 10;
return Math.max(0, Math.min(QUICK_SCORE_MAX, score));
}

/** 送分前基本檢查：分數／回合／模式都要在合理範圍，亂填直接擋下不送。 */
export function validateScoreSubmission(input: {
score: unknown; turns: unknown; mode: unknown; name?: unknown;
}): { ok: boolean; reason: string} {
const score = Number(input.score);
const turns = Number(input.turns);
if (!Number.isFinite(score) || score < 0 || score > 100_000) return { ok: false, reason: '分數超出合理範圍，沒有送出。'};
if (typeof input.mode === 'string' && input.mode.startsWith('quick') && score > QUICK_SCORE_MAX) {
return { ok: false, reason: `快速遊玩分數上限 ${QUICK_SCORE_MAX}，超出範圍沒有送出。`};
}
if (!Number.isFinite(turns) || turns < 0 || turns > 1000) return { ok: false, reason: '回合數超出合理範圍，沒有送出。'};
if (String(input.name?? '').length > 24) return { ok: false, reason: '名字太長，沒有送出。'};
return { ok: true, reason: '分數檢查通過。'};
}

// ---------- 組隊開戰 ----------
function memberFromSlot(generals: General[], slot: QuickLoadoutSlot): BattleArmyMember | null {
const g = generals.find((x) => x.id === slot.generalId);
if (!g) return null;
const general: General = {
...g,
equipment: {
...g.equipment,
...(slot.weaponId? { weapon: slot.weaponId}: {}),
...(slot.horseId? { horse: slot.horseId}: {}),
...(slot.bookId? { book: slot.bookId}: {}),
},
};
return { general, unitId: UNIT_MAP[slot.unitId]? slot.unitId: 't1_militia', troops: 10000, formation: 'yulin'};
}

function aiFillMembers(
generals: General[], faction: Exclude<FactionId, 'neutral'>, count: number,
battleKind: QuickBattleKind, usedIds: Set<string>,
): BattleArmyMember[] {
const pool = generals
.filter((g) => g.faction === faction &&!usedIds.has(g.id))
.sort((a, b) => (b.stats.wu + b.stats.tong + b.stats.zhi) - (a.stats.wu + a.stats.tong + a.stats.zhi));
const slots = defaultQuickLoadout(pool.slice(0, count).map((g) => g.id), battleKind);
return slots.map((s) => memberFromSlot(generals, s)).filter((m): m is BattleArmyMember => Boolean(m));
}

export function createQuickPlayBattle(
rawCfg: QuickPlayConfig,
generals: General[],
): BattleState {
const cfg = sanitizeQuickPlayConfig(rawCfg);
const perSide = cfg.teamSize * generalsPerPlayer(cfg.teamSize);
const playerSide = cfg.onlineSide?? 'attacker';
let attackers: BattleArmyMember[] = [];
let defenders: BattleArmyMember[] = [];
let attackerFaction: FactionId = cfg.playerFaction;
let defenderFaction: FactionId = cfg.enemyFaction;

if (cfg.onlinePlayers && cfg.onlinePlayers.length > 0) {
// 連線：房主依房間各玩家配裝組兩隊，缺的人 AI 補位。
const sorted = [...cfg.onlinePlayers].sort((a, b) => a.slot - b.slot);
for (const p of sorted) {
const members = p.loadout.map((s) => memberFromSlot(generals, s)).filter((m): m is BattleArmyMember => Boolean(m));
if (p.side === 'attacker') { attackers.push(...members); attackerFaction = p.faction;}
else { defenders.push(...members); defenderFaction = p.faction;}
}
const used = new Set([...attackers,...defenders].map((m) => m.general.id));
if (attackers.length < perSide) attackers.push(...aiFillMembers(generals, attackerFaction as never, perSide - attackers.length, cfg.battleKind, used));
const used2 = new Set([...attackers,...defenders].map((m) => m.general.id));
if (defenders.length < perSide) defenders.push(...aiFillMembers(generals, defenderFaction as never, perSide - defenders.length, cfg.battleKind, used2));
} else {
const mine = cfg.loadout.map((s) => memberFromSlot(generals, s)).filter((m): m is BattleArmyMember => Boolean(m));
const used = new Set(mine.map((m) => m.general.id));
// 2對2 打 AI：隊友 AI 補滿我方，敵方全 AI。
const allyFill = aiFillMembers(generals, cfg.playerFaction, Math.max(0, perSide - mine.length), cfg.battleKind, used);
const myTeam = [...mine,...allyFill];
const used2 = new Set(myTeam.map((m) => m.general.id));
const enemyTeam = aiFillMembers(generals, cfg.enemyFaction, perSide, cfg.battleKind, used2);
if (playerSide === 'attacker') { attackers = myTeam; defenders = enemyTeam;}
else { defenders = myTeam; attackers = enemyTeam; attackerFaction = cfg.enemyFaction; defenderFaction = cfg.playerFaction;}
}

const node: MapNode = {
id: `quick_${cfg.battleKind}`,
name: cfg.battleKind === 'siege'? '快速攻城戰': cfg.battleKind === 'naval'? '快速水戰': '快速野戰',
type: cfg.battleKind === 'siege'? 'city': 'ferry',
tier: 'medium', x: 500, y: 300, neighbors: [],
owner: defenderFaction,
taxGold: 0, taxFood: 0,
gateHp: cfg.battleKind === 'siege'? 24000: 0, maxGateHp: cfg.battleKind === 'siege'? 24000: 0,
wallHp: cfg.battleKind === 'siege'? 48000: 0, maxWallHp: cfg.battleKind === 'siege'? 48000: 0,
battlefieldTheme: cfg.battleKind === 'naval'? 'river': cfg.battleKind === 'siege'? 'siege': 'plain',
garrisonTroops: {},
defensePreset: { generalIds: [], maxTroops: 90000, gridPositions: [], aiPolicy: 'aggressive', stratagemTriggers: [], allowDuel: true},
};
const online = cfg.opponent === 'online';
const battle = createBattleState({
mode: 'quick',
node,
attackerFaction,
defenderFaction,
attackers: attackers.slice(0, perSide),
defenders: defenders.slice(0, perSide),
weather: 'sunny',
// 連線時兩邊都真人（AI 補位單位跟著該方玩家回合一起行動，不另外自動打）；
// 打 AI 時敵方自動，我方手動。
isAutoAttacker:!online && playerSide === 'defender',
isAutoDefender:!online && playerSide === 'attacker',
gridSizeOverride: cfg.mapSize === 'small'? 8: 10,
isNavalOverride: cfg.battleKind === 'naval',
hasPort: cfg.battleKind === 'naval',
items: {
[playerSide]: {...cfg.items},
[playerSide === 'attacker'? 'defender': 'attacker']: { herb: 2, wine: 1, clear: 1},
},
quickPlay: {
teamSize: cfg.teamSize, battleKind: cfg.battleKind, mapSize: cfg.mapSize,
maxTurns: cfg.maxTurns, playerSide,
onlineRoomCode: cfg.roomCode, onlineUid: cfg.onlineUid,
},
});
battle.logs.push(
online
? `連線房間 ${cfg.roomCode?? ''}，你是${playerSide === 'attacker'? '攻方': '守方'}，對手${cfg.opponentName? ` ${cfg.opponentName}`: ''}在另一台裝置下令。`
: `${cfg.teamSize}對${cfg.teamSize} 打 AI${cfg.teamSize === 2? '（隊友 AI 補位）': ''}，${cfg.maxTurns} 回合內打完。`,
);
return battle;
}
