// 第十九輪：養成／抽卡收集／每日任務簽到／成就獎盃牆稱號／隨機地圖／
// 夜戰天氣修正／外交擴充／內政擴充／俘虜擴充／好友軍團賽季（本地真做，
// 真連線走 Firebase，config null 時誠實標示）／戰績紀錄／回放分享碼／
// 地圖編輯器分享碼／武將台詞／震動。
// 全部本地資料存 localStorage，不假裝有後台數字。
import { GENERAL_SEEDS } from '../data/generals';
import type { FactionId, TerrainType, WeatherType } from '../types/game';

export const ROUND19_KEY = 'sanguo_round19_v1';

// ---------- 通用 ----------
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function todayKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function seasonIdOf(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}
function encodeShare(obj: unknown): string {
  const json = JSON.stringify(obj);
  const b64 = typeof btoa === 'function'
    ? btoa(unescape(encodeURIComponent(json)))
    : (globalThis as any).Buffer.from(json, 'utf-8').toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeShare<T>(code: string): T | null {
  try {
    const b64 = code.trim().replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof atob === 'function'
      ? decodeURIComponent(escape(atob(b64)))
      : (globalThis as any).Buffer.from(b64, 'base64').toString('utf-8');
    return JSON.parse(json) as T;
  } catch { return null; }
}

// ---------- 資料型別 ----------
export interface GrowthEntry { exp: number; skills: string[] }
export interface FriendEntry { name: string; code: string; addedAt: number }
export interface GuildState { name: string; level: number; exp: number; members: string[]; createdAt: number }
export interface CustomBattleMap {
  id: string; name: string; size: 8 | 10;
  terrain: TerrainType[][]; weather: WeatherType; night: boolean; createdAt: number;
}
export interface ReplayShare {
  id: string; title: string; at: number; winner: string; nodeName: string;
  logLines: string[]; steps?: unknown[];
}
export interface Round19Profile {
  tickets: number;
  pity: number;
  collection: Record<string, number>;
  growth: Record<string, GrowthEntry>;
  daily: { date: string; signed: boolean; streak: number; lastSignDate: string; progress: Record<string, number>; claimed: string[] };
  achievementsClaimed: string[];
  title: string;
  friends: FriendEntry[];
  guild: GuildState | null;
  season: { id: string; points: number; wins: number; losses: number };
  records: { maxDamage: number; generalUsage: Record<string, number>; battles: number; wins: number; losses: number; draws: number };
  chatLog: { from: string; text: string; at: number }[];
  maps: CustomBattleMap[];
  replays: ReplayShare[];
  vibration: boolean;
  myFriendCode: string;
}

export function emptyProfile(): Round19Profile {
  return {
    tickets: 10, pity: 0, collection: {}, growth: {},
    daily: { date: todayKey(), signed: false, streak: 0, lastSignDate: '', progress: {}, claimed: [] },
    achievementsClaimed: [], title: '初出茅廬', friends: [], guild: null,
    season: { id: seasonIdOf(), points: 0, wins: 0, losses: 0 },
    records: { maxDamage: 0, generalUsage: {}, battles: 0, wins: 0, losses: 0, draws: 0 },
    chatLog: [], maps: [], replays: [], vibration: true,
    myFriendCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
  };
}

export function loadProfile(): Round19Profile {
  const base = emptyProfile();
  try {
    const raw = localStorage.getItem(ROUND19_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Round19Profile>;
    const merged: Round19Profile = {
      ...base, ...parsed,
      daily: { ...base.daily, ...(parsed.daily || {}) },
      season: { ...base.season, ...(parsed.season || {}) },
      records: { ...base.records, ...(parsed.records || {}) },
    };
    return rolloverProfile(merged);
  } catch { return base; }
}
export function saveProfile(p: Round19Profile): void {
  try { localStorage.setItem(ROUND19_KEY, JSON.stringify(p)); } catch { /* 忽略 */ }
}
/** 跨日重置每日任務；跨月賽季結算（積分保留一半進新賽季）。 */
export function rolloverProfile(p: Round19Profile, now = new Date()): Round19Profile {
  const today = todayKey(now);
  let next = p;
  if (next.daily.date !== today) {
    const yesterday = todayKey(new Date(now.getTime() - 86400000));
    next = {
      ...next,
      daily: {
        date: today, signed: false,
        streak: next.daily.lastSignDate === yesterday || next.daily.lastSignDate === today ? next.daily.streak : 0,
        lastSignDate: next.daily.lastSignDate, progress: {}, claimed: [],
      },
    };
  }
  const sid = seasonIdOf(now);
  if (next.season.id !== sid) {
    next = { ...next, season: { id: sid, points: Math.floor(next.season.points / 2), wins: 0, losses: 0 } };
  }
  return next;
}

// ---------- 武將養成：經驗＋技能樹 ----------
export interface SkillNode { id: string; branch: string; name: string; desc: string; need?: string; bonus: Partial<Record<'wu' | 'tong' | 'zhi' | 'move' | 'stamina', number>> }
export const SKILL_TREE: SkillNode[] = [
  { id: 'atk1', branch: '猛攻', name: '力拔山兮', desc: '武力 +3', bonus: { wu: 3 } },
  { id: 'atk2', branch: '猛攻', name: '萬人敵', desc: '武力 +5', need: 'atk1', bonus: { wu: 5 } },
  { id: 'atk3', branch: '猛攻', name: '天下無雙', desc: '武力 +8、氣力上限 +20', need: 'atk2', bonus: { wu: 8, stamina: 20 } },
  { id: 'def1', branch: '統御', name: '治軍嚴明', desc: '統率 +3', bonus: { tong: 3 } },
  { id: 'def2', branch: '統御', name: '八陣圖', desc: '統率 +5', need: 'def1', bonus: { tong: 5 } },
  { id: 'def3', branch: '統御', name: '運籌帷幄', desc: '統率 +8、智力 +3', need: 'def2', bonus: { tong: 8, zhi: 3 } },
  { id: 'wis1', branch: '謀略', name: '料事如神', desc: '智力 +3', bonus: { zhi: 3 } },
  { id: 'wis2', branch: '謀略', name: '神機妙算', desc: '智力 +5', need: 'wis1', bonus: { zhi: 5 } },
  { id: 'wis3', branch: '謀略', name: '臥龍鳳雛', desc: '智力 +8、統率 +3', need: 'wis2', bonus: { zhi: 8, tong: 3 } },
  { id: 'spd1', branch: '疾行', name: '日行千里', desc: '移動 +1（戰場）', bonus: { move: 1 } },
  { id: 'spd2', branch: '疾行', name: '疾如風', desc: '氣力上限 +30', need: 'spd1', bonus: { stamina: 30 } },
];
export function growthLevel(exp: number): number {
  return Math.min(50, Math.floor(Math.sqrt(Math.max(0, exp) / 100)) + 1);
}
export function growthExpForLevel(level: number): number { return (level - 1) * (level - 1) * 100; }
export function skillPoints(entry: GrowthEntry | undefined): number {
  if (!entry) return 0;
  return Math.max(0, growthLevel(entry.exp) - 1 - entry.skills.length);
}
export function skillBonuses(entry: GrowthEntry | undefined): Record<'wu' | 'tong' | 'zhi' | 'move' | 'stamina', number> {
  const out = { wu: 0, tong: 0, zhi: 0, move: 0, stamina: 0 };
  if (!entry) return out;
  for (const id of entry.skills) {
    const node = SKILL_TREE.find((s) => s.id === id);
    if (!node) continue;
    for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] += node.bonus[k] || 0;
  }
  // 等級本身也加能力：每 5 級主屬性方向全面 +1（上限 +10）
  const lvBonus = Math.min(10, Math.floor(growthLevel(entry.exp) / 5));
  out.wu += lvBonus; out.tong += lvBonus; out.zhi += lvBonus;
  return out;
}
export function addGrowthExp(p: Round19Profile, generalId: string, exp: number): Round19Profile {
  const cur = p.growth[generalId] || { exp: 0, skills: [] };
  return { ...p, growth: { ...p.growth, [generalId]: { ...cur, exp: cur.exp + Math.max(0, Math.round(exp)) } } };
}
export function learnSkill(p: Round19Profile, generalId: string, skillId: string): { profile: Round19Profile; ok: boolean; reason: string } {
  const node = SKILL_TREE.find((s) => s.id === skillId);
  if (!node) return { profile: p, ok: false, reason: '找不到這個技能。' };
  const cur = p.growth[generalId] || { exp: 0, skills: [] };
  if (cur.skills.includes(skillId)) return { profile: p, ok: false, reason: '已經學過了。' };
  if (node.need && !cur.skills.includes(node.need)) {
    const needName = SKILL_TREE.find((s) => s.id === node.need)?.name;
    return { profile: p, ok: false, reason: `要先學「${needName}」。` };
  }
  if (skillPoints(cur) <= 0) return { profile: p, ok: false, reason: `技能點不足（養成等級 ${growthLevel(cur.exp)}，升級才有新點數）。` };
  const next = { ...p, growth: { ...p.growth, [generalId]: { ...cur, skills: [...cur.skills, skillId] } } };
  return { profile: next, ok: true, reason: `學會「${node.name}」：${node.desc}，開局帶進戰場生效。` };
}

// ---------- 抽卡收集圖鑑稀有度 ----------
export type Rarity = 'SSR' | 'SR' | 'R';
export function rarityOf(priceTier: string): Rarity {
  return priceTier === 'legend' ? 'SSR' : priceTier === 'elite' ? 'SR' : 'R';
}
export const GACHA_RATES: Record<Rarity, number> = { SSR: 0.05, SR: 0.25, R: 0.7 };
export const GACHA_PITY = 30;
export interface GachaResult { generalId: string; name: string; rarity: Rarity; isNew: boolean; count: number; pityHit: boolean }
export function drawGacha(p: Round19Profile, times = 1, rng: () => number = Math.random): { profile: Round19Profile; results: GachaResult[]; ok: boolean; reason: string } {
  if (p.tickets < times) return { profile: p, results: [], ok: false, reason: `招募券不足：要 ${times} 張，只剩 ${p.tickets} 張。每日任務／簽到／成就可拿券。` };
  let next: Round19Profile = { ...p, tickets: p.tickets - times, collection: { ...p.collection } };
  const results: GachaResult[] = [];
  for (let i = 0; i < times; i++) {
    const pityHit = next.pity + 1 >= GACHA_PITY;
    let rarity: Rarity;
    if (pityHit) rarity = 'SSR';
    else {
      const roll = rng();
      rarity = roll < GACHA_RATES.SSR ? 'SSR' : roll < GACHA_RATES.SSR + GACHA_RATES.SR ? 'SR' : 'R';
    }
    const pool = GENERAL_SEEDS.filter((g) => rarityOf(g.priceTier) === rarity);
    const pick = pool[Math.floor(rng() * pool.length)] || GENERAL_SEEDS[0];
    const isNew = !next.collection[pick.id];
    next.collection[pick.id] = (next.collection[pick.id] || 0) + 1;
    next = { ...next, pity: rarity === 'SSR' ? 0 : next.pity + 1 };
    if (!isNew) next = addGrowthExp(next, pick.id, rarity === 'SSR' ? 200 : rarity === 'SR' ? 100 : 40);
    results.push({ generalId: pick.id, name: pick.name, rarity, isNew, count: next.collection[pick.id], pityHit });
  }
  next = bumpDaily(next, 'gacha', times);
  return { profile: next, results, ok: true, reason: `抽了 ${times} 次，剩 ${next.tickets} 張券（保底 ${next.pity}/${GACHA_PITY}）。` };
}
export function collectionStats(p: Round19Profile): { owned: number; total: number; pct: number; byRarity: Record<Rarity, { owned: number; total: number }> } {
  const byRarity: Record<Rarity, { owned: number; total: number }> = { SSR: { owned: 0, total: 0 }, SR: { owned: 0, total: 0 }, R: { owned: 0, total: 0 } };
  for (const g of GENERAL_SEEDS) {
    const r = rarityOf(g.priceTier);
    byRarity[r].total++;
    if (p.collection[g.id]) byRarity[r].owned++;
  }
  const owned = Object.keys(p.collection).filter((id) => GENERAL_SEEDS.some((g) => g.id === id)).length;
  return { owned, total: GENERAL_SEEDS.length, pct: Math.round((owned / GENERAL_SEEDS.length) * 100), byRarity };
}

// ---------- 每日任務＋簽到 ----------
export interface DailyTask { id: string; name: string; target: number; rewardTickets: number; event: string }
export const DAILY_TASKS: DailyTask[] = [
  { id: 'battle1', name: '打完 1 場戰鬥', target: 1, rewardTickets: 1, event: 'battle' },
  { id: 'win1', name: '贏下 1 場戰鬥', target: 1, rewardTickets: 2, event: 'win' },
  { id: 'gacha1', name: '抽卡 1 次', target: 1, rewardTickets: 1, event: 'gacha' },
  { id: 'train1', name: '養成訓練 1 次（或學技能）', target: 1, rewardTickets: 1, event: 'train' },
  { id: 'battle3', name: '打完 3 場戰鬥', target: 3, rewardTickets: 3, event: 'battle' },
];
export const SIGN_REWARDS = [1, 1, 2, 2, 3, 3, 5]; // 連續簽到第 1..7 天招募券
export function bumpDaily(p: Round19Profile, event: string, n = 1): Round19Profile {
  const rolled = rolloverProfile(p);
  return { ...rolled, daily: { ...rolled.daily, progress: { ...rolled.daily.progress, [event]: (rolled.daily.progress[event] || 0) + n } } };
}
export function signInToday(p: Round19Profile, now = new Date()): { profile: Round19Profile; ok: boolean; reason: string; reward: number } {
  const rolled = rolloverProfile(p, now);
  if (rolled.daily.signed) return { profile: rolled, ok: false, reason: '今天已經簽到過了，明天再來。', reward: 0 };
  const streak = rolled.daily.streak + 1;
  const reward = SIGN_REWARDS[Math.min(streak, 7) - 1];
  const next = {
    ...rolled, tickets: rolled.tickets + reward,
    daily: { ...rolled.daily, signed: true, streak, lastSignDate: todayKey(now) },
  };
  return { profile: next, ok: true, reason: `簽到成功（連續 ${streak} 天），招募券 +${reward}。`, reward };
}
export function claimDailyTask(p: Round19Profile, taskId: string): { profile: Round19Profile; ok: boolean; reason: string } {
  const rolled = rolloverProfile(p);
  const task = DAILY_TASKS.find((t) => t.id === taskId);
  if (!task) return { profile: rolled, ok: false, reason: '找不到這個任務。' };
  if (rolled.daily.claimed.includes(taskId)) return { profile: rolled, ok: false, reason: '今天已經領過了。' };
  const prog = rolled.daily.progress[task.event] || 0;
  if (prog < task.target) return { profile: rolled, ok: false, reason: `還沒完成：${task.name}（${prog}/${task.target}）。` };
  const next = {
    ...rolled, tickets: rolled.tickets + task.rewardTickets,
    daily: { ...rolled.daily, claimed: [...rolled.daily.claimed, taskId] },
  };
  return { profile: next, ok: true, reason: `領取「${task.name}」獎勵：招募券 +${task.rewardTickets}。` };
}

// ---------- 成就獎盃牆＋稱號 ----------
export interface TrophyDef { id: string; name: string; desc: string; title: string; rewardTickets: number; check: (p: Round19Profile) => boolean }
export const TROPHIES: TrophyDef[] = [
  { id: 'first_battle', name: '初陣', desc: '打完 1 場戰鬥', title: '初陣之將', rewardTickets: 1, check: (p) => p.records.battles >= 1 },
  { id: 'win10', name: '百戰不殆', desc: '贏下 10 場戰鬥', title: '常勝將軍', rewardTickets: 3, check: (p) => p.records.wins >= 10 },
  { id: 'win50', name: '天下名將', desc: '贏下 50 場戰鬥', title: '天下名將', rewardTickets: 10, check: (p) => p.records.wins >= 50 },
  { id: 'collect10', name: '廣納賢才', desc: '圖鑑收集 10 位武將', title: '求賢若渴', rewardTickets: 2, check: (p) => collectionStats(p).owned >= 10 },
  { id: 'collect30', name: '群英薈萃', desc: '圖鑑收集 30 位武將', title: '群英之主', rewardTickets: 5, check: (p) => collectionStats(p).owned >= 30 },
  { id: 'collect_all', name: '三國全圖鑑', desc: '圖鑑收集全部 92 位武將', title: '三國霸主', rewardTickets: 30, check: (p) => collectionStats(p).owned >= collectionStats(p).total },
  { id: 'ssr1', name: '天降神將', desc: '抽到 1 位 SSR 武將', title: '天命所歸', rewardTickets: 2, check: (p) => GENERAL_SEEDS.some((g) => rarityOf(g.priceTier) === 'SSR' && p.collection[g.id]) },
  { id: 'damage1', name: '一擊破萬', desc: '單場最高傷害紀錄達 10000', title: '破軍之將', rewardTickets: 3, check: (p) => p.records.maxDamage >= 10000 },
  { id: 'growth10', name: '名師高徒', desc: '任一武將養成等級達 10', title: '育才名師', rewardTickets: 3, check: (p) => Object.values(p.growth).some((g) => growthLevel(g.exp) >= 10) },
  { id: 'sign7', name: '勤政七日', desc: '連續簽到 7 天', title: '勤政愛民', rewardTickets: 5, check: (p) => p.daily.streak >= 7 },
  { id: 'season_gold', name: '賽季黃金', desc: '賽季積分達 500', title: '賽季強者', rewardTickets: 5, check: (p) => p.season.points >= 500 },
  { id: 'guild1', name: '開宗立派', desc: '建立或加入軍團', title: '軍團之主', rewardTickets: 2, check: (p) => !!p.guild },
];
export function claimTrophy(p: Round19Profile, trophyId: string): { profile: Round19Profile; ok: boolean; reason: string } {
  const t = TROPHIES.find((x) => x.id === trophyId);
  if (!t) return { profile: p, ok: false, reason: '找不到這個成就。' };
  if (p.achievementsClaimed.includes(trophyId)) return { profile: p, ok: false, reason: '已經領過了。' };
  if (!t.check(p)) return { profile: p, ok: false, reason: `還沒達成：${t.desc}。` };
  const next = { ...p, tickets: p.tickets + t.rewardTickets, achievementsClaimed: [...p.achievementsClaimed, trophyId] };
  return { profile: next, ok: true, reason: `成就「${t.name}」達成！招募券 +${t.rewardTickets}，解鎖稱號「${t.title}」。` };
}
export function unlockedTitles(p: Round19Profile): string[] {
  return ['初出茅廬', ...TROPHIES.filter((t) => p.achievementsClaimed.includes(t.id)).map((t) => t.title)];
}

// ---------- 隨機地圖產生器＋編輯器分享碼 ----------
export function generateRandomMap(seed: number, size: 8 | 10 = 10): CustomBattleMap {
  const rng = mulberry32(seed);
  const terrain: TerrainType[][] = [];
  for (let y = 0; y < size; y++) {
    const row: TerrainType[] = [];
    for (let x = 0; x < size; x++) {
      if (x <= 1 || x >= size - 2) { row.push('plain'); continue; } // 出生區保持平地
      const r = rng();
      row.push(r < 0.14 ? 'forest' : r < 0.24 ? 'mountain' : r < 0.32 ? 'water' : 'plain');
    }
    terrain.push(row);
  }
  // 河流貫穿一欄（隨機）
  if (rng() < 0.5) {
    const col = 3 + Math.floor(rng() * (size - 6));
    for (let y = 0; y < size; y++) if (rng() < 0.8) terrain[y][col] = 'water';
  }
  const weathers: WeatherType[] = ['sunny', 'rain', 'wind', 'fog', 'winter'];
  return {
    id: `rand_${seed}`, name: `隨機戰場 #${seed}`, size, terrain,
    weather: weathers[Math.floor(rng() * weathers.length)],
    night: rng() < 0.3, createdAt: Date.now(),
  };
}
export function validateCustomMap(m: Partial<CustomBattleMap>): { ok: boolean; reason?: string } {
  if (!m.name?.trim()) return { ok: false, reason: '地圖要有名字。' };
  if (m.size !== 8 && m.size !== 10) return { ok: false, reason: '地圖大小只能 8×8 或 10×10。' };
  if (!Array.isArray(m.terrain) || m.terrain.length !== m.size || m.terrain.some((r) => !Array.isArray(r) || r.length !== m.size)) {
    return { ok: false, reason: '地形格子數量不對。' };
  }
  const valid: TerrainType[] = ['plain', 'forest', 'mountain', 'water', 'wall'];
  if (m.terrain.some((r) => r.some((c) => !valid.includes(c)))) return { ok: false, reason: '有不認識的地形。' };
  return { ok: true };
}
export function encodeMapShare(m: CustomBattleMap): string { return `MAP1.${encodeShare(m)}`; }
export function decodeMapShare(code: string): CustomBattleMap | null {
  if (!code.trim().startsWith('MAP1.')) return null;
  const m = decodeShare<CustomBattleMap>(code.trim().slice(5));
  if (!m || !validateCustomMap(m).ok) return null;
  return m;
}
export function encodeReplayShare(r: ReplayShare): string { return `RPL1.${encodeShare(r)}`; }
export function decodeReplayShare(code: string): ReplayShare | null {
  if (!code.trim().startsWith('RPL1.')) return null;
  const r = decodeShare<ReplayShare>(code.trim().slice(5));
  if (!r || !Array.isArray(r.logLines)) return null;
  return r;
}

// ---------- 夜戰／天氣戰場修正（引擎共用） ----------
export interface BattleConditionMods { moveDelta: number; rangedMult: number; fireMult: number; ambushMult: number; desc: string }
export function battleConditionMods(weather: WeatherType, night?: boolean): BattleConditionMods {
  let moveDelta = 0; let rangedMult = 1; let fireMult = 1; let ambushMult = 1;
  const parts: string[] = [];
  if (night) { rangedMult *= 0.8; ambushMult *= 1.3; parts.push('夜戰：遠程傷害 -20%、伏兵突襲 +30%'); }
  if (weather === 'rain') { fireMult = 0; parts.push('雨天：火攻失效、水攻 +30%'); }
  if (weather === 'fog') { rangedMult *= 0.85; ambushMult *= 1.25; parts.push('大霧：遠程 -15%、伏兵 +25%'); }
  if (weather === 'winter') { moveDelta -= 1; fireMult *= 0.8; parts.push('寒冬（雪地）：移動 -1、火攻 -20%'); }
  if (weather === 'wind') { fireMult *= 1.2; parts.push('大風：火攻擴散、火傷 +20%'); }
  return { moveDelta, rangedMult, fireMult, ambushMult, desc: parts.join('；') || '晴天白日：無特殊修正' };
}

// ---------- 外交擴充：結盟／停戰／借道／聯姻／威脅（AI 回應） ----------
export type DiplomacyAction = 'ally' | 'truce' | 'borrow_path' | 'marriage' | 'threaten';
export interface DiplomacyDecision { accepted: boolean; reason: string; goldCost: number; reputationDelta: number; relationStatus: 'ally' | 'truce' | 'war' | null; turns: number; borrowPath: boolean }
export function evaluateDiplomacy(args: {
  action: DiplomacyAction; currentStatus: 'war' | 'truce' | 'ally' | 'none';
  reputation: number; powerRatio: number; // 我方實力/對方實力
  rng?: () => number;
}): DiplomacyDecision {
  const rng = args.rng || Math.random;
  const rep = Math.max(0, Math.min(100, args.reputation));
  const base = { goldCost: 0, reputationDelta: 0, relationStatus: null as DiplomacyDecision['relationStatus'], turns: 0, borrowPath: false };
  switch (args.action) {
    case 'ally': {
      const chance = 0.25 + rep / 200 + (args.currentStatus === 'truce' ? 0.2 : 0) + (args.powerRatio > 1.2 ? 0.1 : 0);
      const ok = rng() < chance;
      return { ...base, accepted: ok, relationStatus: ok ? 'ally' : null, turns: ok ? 8 : 0, reason: ok ? '對方同意結盟 8 回合，同盟每回合貿易 +100 金。' : '對方婉拒結盟（名聲越高、停戰中越容易成功）。' };
    }
    case 'truce': {
      const chance = 0.45 + rep / 250 + (args.powerRatio > 1 ? 0.15 : 0);
      const ok = rng() < chance;
      return { ...base, accepted: ok, relationStatus: ok ? 'truce' : null, turns: ok ? 4 : 0, reason: ok ? '對方同意停戰 4 回合，期間互不進攻。' : '對方拒絕停戰，想繼續打。' };
    }
    case 'borrow_path': {
      const ok = args.currentStatus === 'ally' || (args.currentStatus === 'truce' && rng() < 0.6);
      return { ...base, accepted: ok, borrowPath: ok, turns: ok ? 3 : 0, reason: ok ? '對方同意借道 3 回合：我方行軍可經對方城池（進攻路線可穿越）。' : '對方不借道（同盟必准、停戰有機會、交戰中不准）。' };
    }
    case 'marriage': {
      const chance = 0.35 + rep / 200;
      const ok = rng() < chance;
      return { ...base, accepted: ok, goldCost: 300, reputationDelta: ok ? 10 : 0, relationStatus: ok ? 'ally' : null, turns: ok ? 10 : 0, reason: ok ? '聯姻成功！結盟 10 回合，名聲 +10（聘禮 300 金）。' : '對方婉拒聯姻（聘禮不收）。' };
    }
    case 'threaten': {
      const ok = args.powerRatio >= 1.5 && rng() < 0.7;
      return { ...base, accepted: ok, reputationDelta: -8, relationStatus: ok ? 'truce' : 'war', turns: ok ? 3 : 0, reason: ok ? '對方被軍勢嚇住，同意停戰 3 回合（名聲 -8）。' : '威脅失敗，對方更敵視（名聲 -8）。實力要明顯比對方強才有用。' };
    }
  }
}

// ---------- 內政擴充：屯田／徵稅／修城／招募名士 ----------
export type InternalAction = 'tuntian' | 'tax' | 'repair' | 'recruit_scholar';
export interface InternalResult { goldDelta: number; foodDelta: number; gateHeal: number; wallHeal: number; scholarName?: string; loyaltyDelta: number; desc: string }
const SCHOLARS = ['水鏡先生', '龐德公', '黃承彥', '管寧', '華佗', '左慈', '于吉', '南華老仙'];
export function internalAction(kind: InternalAction, zheng: number, rng: () => number = Math.random): InternalResult {
  const z = Math.max(30, zheng);
  switch (kind) {
    case 'tuntian': {
      const food = Math.round(300 + z * 4);
      return { goldDelta: -50, foodDelta: food, gateHeal: 0, wallHeal: 0, loyaltyDelta: 2, desc: `屯田開墾：花 50 金，糧草 +${food}，民心忠誠 +2。` };
    }
    case 'tax': {
      const gold = Math.round(220 + z * 3);
      return { goldDelta: gold, foodDelta: 0, gateHeal: 0, wallHeal: 0, loyaltyDelta: -2, desc: `徵稅：金幣 +${gold}，但民心忠誠 -2。` };
    }
    case 'repair':
      return { goldDelta: -100, foodDelta: 0, gateHeal: 10000, wallHeal: 15000, loyaltyDelta: 1, desc: '修城：花 100 金，城門 +10000、城牆 +15000。' };
    case 'recruit_scholar': {
      const name = SCHOLARS[Math.floor(rng() * SCHOLARS.length)];
      const gold = Math.round(100 + z * 1.5);
      return { goldDelta: gold, foodDelta: Math.round(z * 2), gateHeal: 0, wallHeal: 0, scholarName: name, loyaltyDelta: 3, desc: `招募名士【${name}】來訪獻策：金幣 +${gold}、糧草 +${Math.round(z * 2)}、全軍忠誠 +3。` };
    }
  }
}

// ---------- 俘虜擴充：招降／放走／關押／贖金 ----------
export type PrisonerAction = 'recruit' | 'release' | 'hold' | 'ransom';
export function prisonerActionResult(action: PrisonerAction, args: { loyalty: number; mei: number; rng?: () => number }): {
  success: boolean; goldDelta: number; reputationDelta: number; loyaltyDelta: number; desc: string;
} {
  const rng = args.rng || Math.random;
  switch (action) {
    case 'recruit': {
      const chance = Math.max(0.1, Math.min(0.9, (100 - args.loyalty) / 120 + args.mei / 300));
      const ok = rng() < chance;
      return { success: ok, goldDelta: 0, reputationDelta: ok ? 2 : 0, loyaltyDelta: ok ? 0 : 5, desc: ok ? '招降成功！俘虜歸順我軍（忠誠 80）。' : '招降失敗，對方寧死不降（忠誠反而 +5，可關押等忠誠下降或放走換名聲）。' };
    }
    case 'release':
      return { success: true, goldDelta: 0, reputationDelta: 8, loyaltyDelta: 0, desc: '放走俘虜回原勢力，名聲 +8。' };
    case 'hold':
      return { success: true, goldDelta: 0, reputationDelta: 0, loyaltyDelta: -10, desc: '繼續關押：俘虜忠誠 -10（之後招降更容易），不能出征。' };
    case 'ransom': {
      const gold = 200 + Math.round(args.loyalty * 2);
      return { success: true, goldDelta: gold, reputationDelta: -2, loyaltyDelta: 0, desc: `原勢力付贖金 ${gold} 金贖回俘虜，名聲 -2。` };
    }
  }
}

// ---------- 好友／軍團／賽季段位（本地真做） ----------
export function addFriend(p: Round19Profile, name: string, code: string): { profile: Round19Profile; ok: boolean; reason: string } {
  const cleanName = name.trim(); const cleanCode = code.trim().toUpperCase();
  if (!cleanName || cleanCode.length < 4) return { profile: p, ok: false, reason: '好友名字和好友碼（至少 4 碼）都要填。' };
  if (cleanCode === p.myFriendCode) return { profile: p, ok: false, reason: '不能加自己。' };
  if (p.friends.some((f) => f.code === cleanCode)) return { profile: p, ok: false, reason: '這個好友碼已經在名單裡了。' };
  return { profile: { ...p, friends: [...p.friends, { name: cleanName, code: cleanCode, addedAt: Date.now() }] }, ok: true, reason: `已把 ${cleanName} 加進好友名單（本地保存；真連線在線狀態等 Firebase 設定）。` };
}
export function createGuild(p: Round19Profile, name: string): { profile: Round19Profile; ok: boolean; reason: string } {
  if (!name.trim()) return { profile: p, ok: false, reason: '軍團要有名字。' };
  if (p.guild) return { profile: p, ok: false, reason: `你已經在軍團「${p.guild.name}」裡了。` };
  const guild: GuildState = { name: name.trim(), level: 1, exp: 0, members: ['我'], createdAt: Date.now() };
  return { profile: { ...p, guild }, ok: true, reason: `軍團「${guild.name}」建立！打贏戰鬥軍團經驗 +20，升級全團獎勵招募券。真多人軍團戰等 Firebase。` };
}
export function guildExpGain(p: Round19Profile, exp: number): Round19Profile {
  if (!p.guild) return p;
  const total = p.guild.exp + exp;
  const level = Math.min(10, Math.floor(total / 200) + 1);
  const leveled = level > p.guild.level;
  return {
    ...p,
    tickets: p.tickets + (leveled ? level : 0),
    guild: { ...p.guild, exp: total, level },
  };
}
export const SEASON_RANKS: { name: string; min: number }[] = [
  { name: '王者', min: 2000 }, { name: '鑽石', min: 1200 }, { name: '白金', min: 800 },
  { name: '黃金', min: 500 }, { name: '白銀', min: 250 }, { name: '青銅', min: 0 },
];
export function seasonRank(points: number): string {
  return (SEASON_RANKS.find((r) => points >= r.min) || SEASON_RANKS[SEASON_RANKS.length - 1]).name;
}
export function recordSeasonResult(p: Round19Profile, won: boolean, score: number): Round19Profile {
  const rolled = rolloverProfile(p);
  const delta = won ? 30 + Math.round(score / 50) : -15;
  return {
    ...rolled,
    season: {
      ...rolled.season,
      points: Math.max(0, rolled.season.points + delta),
      wins: rolled.season.wins + (won ? 1 : 0),
      losses: rolled.season.losses + (won ? 0 : 1),
    },
  };
}

// ---------- 戰績紀錄 ----------
export function recordBattleRecords(p: Round19Profile, args: {
  won: boolean | null; generalIds: string[]; maxDamage: number;
}): Round19Profile {
  let next = bumpDaily(p, 'battle', 1);
  if (args.won) next = bumpDaily(next, 'win', 1);
  const usage = { ...next.records.generalUsage };
  for (const id of args.generalIds) usage[id] = (usage[id] || 0) + 1;
  next = {
    ...next,
    records: {
      ...next.records, generalUsage: usage,
      maxDamage: Math.max(next.records.maxDamage, Math.round(args.maxDamage || 0)),
      battles: next.records.battles + 1,
      wins: next.records.wins + (args.won === true ? 1 : 0),
      losses: next.records.losses + (args.won === false ? 1 : 0),
      draws: next.records.draws + (args.won === null ? 1 : 0),
    },
  };
  if (args.won) next = guildExpGain(next, 20);
  return next;
}
export function winRate(p: Round19Profile): number {
  return p.records.battles ? Math.round((p.records.wins / p.records.battles) * 100) : 0;
}
export function mostUsedGenerals(p: Round19Profile, n = 5): { id: string; name: string; count: number }[] {
  return Object.entries(p.records.generalUsage)
    .sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([id, count]) => ({ id, name: GENERAL_SEEDS.find((g) => g.id === id)?.name || id, count }));
}

// ---------- 武將台詞／快捷喊話／震動 ----------
export const GENERAL_QUOTES: Record<string, string[]> = {
  guanyu: ['關某在此，誰敢一戰！', '青龍偃月，斬將奪旗！'],
  zhangfei: ['燕人張翼德在此！', '誰敢與我決一死戰！'],
  zhaoyun: ['常山趙子龍，七進七出！', '主公勿憂，雲來也！'],
  lvbu: ['人中呂布，馬中赤兔！', '誰能擋我方天畫戟！'],
  caocao: ['寧教我負天下人！', '天下英雄，唯使君與操耳。'],
  zhugeliang: ['運籌帷幄，決勝千里。', '鞠躬盡瘁，死而後已。'],
  zhouyu: ['既生瑜，何生亮……不，今天我贏！', '火燒連營，東風助我！'],
  liubei: ['勿以惡小而為之。', '桃園結義，誓同生死！'],
};
export function quoteFor(generalId: string, generalName: string, rng: () => number = Math.random): string {
  const list = GENERAL_QUOTES[generalId];
  if (list?.length) return list[Math.floor(rng() * list.length)];
  return `${generalName}在此，迎戰！`;
}
export const QUICK_CHAT_PHRASES = ['打得好！', '小心埋伏！', '集火打他！', '我來守城！', '快攻城門！', '好計謀！', '再來一場！', '認輸吧！'];
export function vibrateDevice(pattern: number | number[] = 60): boolean {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) return navigator.vibrate(pattern);
  } catch { /* 忽略 */ }
  return false;
}
export function factionName(id: FactionId): string {
  return ({ wei: '曹魏', shu: '蜀漢', wu: '東吳', qun: '群雄', nanman: '南蠻', neutral: '中立' } as Record<FactionId, string>)[id];
}
