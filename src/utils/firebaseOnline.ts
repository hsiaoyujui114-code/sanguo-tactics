// 第十八輪：Firebase Firestore 連線（不同機多人）、玩家計數、快速配對。
// - config 仍 null（Alan 還沒照 FIREBASE_SETUP.md 建專案）時一律誠實回
//   ok:false「後台尚未設定」，絕不假裝連線成功、不給假數字。
// - 身分：Google 登入 uid 優先，沒有就匿名 uid；同一 uid 只計一次玩家。
// - 房間文件 rooms/{code}：參與者名單、配裝、戰場快照、seq 去重、心跳。
// - 快速配對佇列 matchQueue/{uid}：等到同條件對手就建房。
import { ensureOnlineIdentity, getCloudFirestore, isCloudConfigured } from './cloudSave';
import {
  generateRoomCode, isValidRoomCode, normalizeRoomCode, pickMatchCandidates,
  sanitizeQuickPlayConfig, type MatchQueueEntry,
} from './round18';
import type { BattleState, QuickPlayConfig } from '../types/game';

export interface OnlineResult {
  ok: boolean;
  reason: string;
  uid?: string;
  displayName?: string;
  isAnonymous?: boolean;
}

export const ONLINE_NOT_CONFIGURED =
  '玩家計數、全玩家排行榜、對局記錄走 Cloudflare 已上線；連線對戰後台尚未設定（Firebase config 還是空的），房間碼／快速配對還不能用，快速遊玩可先打 AI。照 FIREBASE_SETUP.md 設定好就能不同機連線。';

export function onlineStatusText(): string {
  return isCloudConfigured()
    ? 'Firebase 後台已設定：可登入計數、房間碼連線、快速配對、全玩家排行榜。'
    : ONLINE_NOT_CONFIGURED;
}

function errText(err: unknown): string {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (e?.code === 'permission-denied') return 'Firestore 拒絕存取，請確認 FIREBASE_SETUP.md 的安全規則已發布。';
  return e?.message ? String(e.message) : String(err ?? '未知錯誤');
}

export interface RoomPlayer {
  uid: string;
  name: string;
  side: 'attacker' | 'defender';
  slot: number;
  faction: QuickPlayConfig['playerFaction'];
  loadout: QuickPlayConfig['loadout'];
  items: Record<string, number>;
  status: 'waiting' | 'playing' | 'left';
  lastSeenMs: number;
}

export interface OnlineRoom {
  code: string;
  status: 'waiting' | 'playing' | 'finished';
  hostUid: string;
  teamSize: 1 | 2;
  battleKind: QuickPlayConfig['battleKind'];
  mapSize: QuickPlayConfig['mapSize'];
  maxTurns: number;
  playerUids: string[];
  players: Record<string, RoomPlayer>;
  battle: BattleState | null;
  seq: number;
  lastActorUid?: string;
  aiFill?: boolean;
  updatedAtMs?: number;
}

function playerFromConfig(uid: string, cfg: QuickPlayConfig, side: 'attacker' | 'defender', slot: number): RoomPlayer {
  return {
    uid,
    name: cfg.playerName || '玩家',
    side, slot,
    faction: cfg.playerFaction,
    loadout: cfg.loadout,
    items: cfg.items,
    status: 'waiting',
    lastSeenMs: Date.now(),
  };
}

// ---------- 玩家計數（同帳戶不重複） ----------

/**
 * 登入（Google 優先、否則匿名）並登記玩家：players/{uid} 第一次出現才把
 * stats/global.playerCount +1（交易保證不重複計），之後同 uid 只更新最後上線。
 */
export async function registerPlayerAndCount(
  playerName?: string, preferGoogle = false,
): Promise<OnlineResult & { playerCount?: number; isNewPlayer?: boolean }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity(preferGoogle);
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    const fs = signed.fs;
    const playerRef = fs.doc(signed.db, 'players', signed.uid);
    const statsRef = fs.doc(signed.db, 'stats', 'global');
    let isNewPlayer = false;
    let playerCount = 0;
    await fs.runTransaction(signed.db, async (tx: any) => {
      const playerSnap = await tx.get(playerRef);
      const statsSnap = await tx.get(statsRef);
      const current = statsSnap.exists() ? Number(statsSnap.data()?.playerCount ?? 0) : 0;
      isNewPlayer = !playerSnap.exists();
      playerCount = isNewPlayer ? current + 1 : current;
      tx.set(playerRef, {
        uid: signed.uid,
        name: (playerName || signed.displayName || '玩家').slice(0, 24),
        isAnonymous: Boolean(signed.isAnonymous),
        firstSeenAt: playerSnap.exists() ? playerSnap.data()?.firstSeenAt ?? fs.serverTimestamp() : fs.serverTimestamp(),
        lastSeenAt: fs.serverTimestamp(),
      }, { merge: true });
      tx.set(statsRef, { playerCount, updatedAt: fs.serverTimestamp() }, { merge: true });
    });
    return {
      ok: true, uid: signed.uid, displayName: signed.displayName, isAnonymous: signed.isAnonymous,
      playerCount, isNewPlayer,
      reason: isNewPlayer
        ? `歡迎新玩家！你是第 ${playerCount} 位玩家（同帳戶只算一次）。`
        : `歡迎回來，目前共有 ${playerCount} 位玩家（你已計過，不重複算）。`,
    };
  } catch (err) {
    return { ok: false, reason: `玩家計數失敗：${errText(err)}` };
  }
}

/** 只讀玩家總數（不登入）；未設定誠實回 ok:false，不給假數字。 */
export async function getPlayerCount(): Promise<OnlineResult & { playerCount?: number }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const cloud = await getCloudFirestore();
  if (!cloud.ok || !cloud.db || !cloud.fs) return cloud;
  try {
    const snap = await cloud.fs.getDoc(cloud.fs.doc(cloud.db, 'stats', 'global'));
    if (!snap.exists()) return { ok: true, reason: '還沒有玩家登記過。', playerCount: 0 };
    return { ok: true, reason: '已讀取玩家總數。', playerCount: Number(snap.data()?.playerCount ?? 0) };
  } catch (err) {
    return { ok: false, reason: `讀取玩家總數失敗：${errText(err)}` };
  }
}

// ---------- 房間碼邀請 ----------

export async function createOnlineRoom(rawCfg: QuickPlayConfig): Promise<OnlineResult & { room?: OnlineRoom }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const cfg = sanitizeQuickPlayConfig(rawCfg);
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    const fs = signed.fs;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateRoomCode();
      const ref = fs.doc(signed.db, 'rooms', code);
      const existing = await fs.getDoc(ref);
      if (existing.exists()) continue;
      const room: OnlineRoom = {
        code, status: 'waiting', hostUid: signed.uid,
        teamSize: cfg.teamSize, battleKind: cfg.battleKind, mapSize: cfg.mapSize, maxTurns: cfg.maxTurns,
        playerUids: [signed.uid],
        players: { [signed.uid]: playerFromConfig(signed.uid, cfg, 'attacker', 0) },
        battle: null, seq: 0, updatedAtMs: Date.now(),
      };
      await fs.setDoc(ref, { ...room, createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp() });
      return { ok: true, uid: signed.uid, room, reason: `房間建好了，房間碼 ${code}，把房間碼給朋友在另一台裝置輸入加入。` };
    }
    return { ok: false, reason: '房間碼一直撞號，請再試一次。' };
  } catch (err) {
    return { ok: false, reason: `建立房間失敗：${errText(err)}` };
  }
}

/** 加入房間；已在房內＝斷線重連（更新心跳、拿回原本位置）。 */
export async function joinOnlineRoom(
  rawCode: string, rawCfg: QuickPlayConfig,
): Promise<OnlineResult & { room?: OnlineRoom; side?: 'attacker' | 'defender'; reconnected?: boolean }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const code = normalizeRoomCode(rawCode);
  if (!isValidRoomCode(code)) return { ok: false, reason: '房間碼要 6 碼英數字，請確認後再輸入。' };
  const cfg = sanitizeQuickPlayConfig(rawCfg);
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  const myUid: string = signed.uid;
  try {
    const fs = signed.fs;
    const ref = fs.doc(signed.db, 'rooms', code);
    let result: { room: OnlineRoom; side: 'attacker' | 'defender'; reconnected: boolean } | null = null;
    await fs.runTransaction(signed.db, async (tx: any) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error(`找不到房間 ${code}，請確認房間碼。`);
      const room = snap.data() as OnlineRoom;
      const existing = room.players?.[myUid];
      if (existing) {
        const players: Record<string, RoomPlayer> = { ...room.players, [myUid]: { ...existing, status: room.status === 'playing' ? 'playing' : 'waiting', lastSeenMs: Date.now() } };
        tx.update(ref, { players, updatedAtMs: Date.now(), updatedAt: fs.serverTimestamp() });
        result = { room: { ...room, players }, side: existing.side, reconnected: true };
        return;
      }
      if (room.status !== 'waiting') throw new Error('這場已經開始了，不能中途加入（原本的玩家可用同帳戶重連）。');
      const capacity = room.teamSize * 2;
      if (room.playerUids.length >= capacity) throw new Error(`房間已滿（${capacity} 人）。`);
      const slot = room.playerUids.length;
      // 位置分配：slot0 攻方、slot1 守方、slot2 攻方隊友、slot3 守方隊友
      const side: 'attacker' | 'defender' = slot % 2 === 0 ? 'attacker' : 'defender';
      const players = { ...room.players, [myUid]: playerFromConfig(myUid, { ...cfg, teamSize: room.teamSize, battleKind: room.battleKind }, side, slot) };
      const playerUids = [...room.playerUids, myUid];
      tx.update(ref, { players, playerUids, updatedAtMs: Date.now(), updatedAt: fs.serverTimestamp() });
      result = { room: { ...room, players, playerUids }, side, reconnected: false };
    });
    const r = result as unknown as { room: OnlineRoom; side: 'attacker' | 'defender'; reconnected: boolean };
    return {
      ok: true, uid: signed.uid, room: r.room, side: r.side, reconnected: r.reconnected,
      reason: r.reconnected ? `已重連回房間 ${code}（${r.side === 'attacker' ? '攻方' : '守方'}）。`
        : `已加入房間 ${code}，你是${r.side === 'attacker' ? '攻方' : '守方'}，等人齊房主開打。`,
    };
  } catch (err) {
    return { ok: false, reason: `加入房間失敗：${errText(err)}` };
  }
}

/** 訂閱房間變化（對手加入／開打／回合同步／離開）。回傳取消訂閱函式。 */
export async function subscribeOnlineRoom(
  rawCode: string, onRoom: (room: OnlineRoom) => void, onError?: (reason: string) => void,
): Promise<{ ok: boolean; reason: string; unsubscribe?: () => void }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const cloud = await getCloudFirestore();
  if (!cloud.ok || !cloud.db || !cloud.fs) return cloud;
  const code = normalizeRoomCode(rawCode);
  const ref = cloud.fs.doc(cloud.db, 'rooms', code);
  const unsubscribe = cloud.fs.onSnapshot(ref,
    (snap: any) => { if (snap.exists()) onRoom(snap.data() as OnlineRoom); },
    (err: unknown) => onError?.(`房間同步中斷：${errText(err)}`),
  );
  return { ok: true, reason: '已訂閱房間同步。', unsubscribe };
}

/** 房主開打（人齊或 AI 補位）：把開局戰場寫進房間文件，seq=1。 */
export async function startOnlineRoomBattle(
  rawCode: string, battle: BattleState, aiFill: boolean,
): Promise<OnlineResult> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    const fs = signed.fs;
    const ref = fs.doc(signed.db, 'rooms', normalizeRoomCode(rawCode));
    const snap = await fs.getDoc(ref);
    if (!snap.exists()) return { ok: false, reason: '房間不存在了。' };
    const room = snap.data() as OnlineRoom;
    if (room.hostUid !== signed.uid) return { ok: false, reason: '只有房主能開打。' };
    const players = Object.fromEntries(
      Object.entries(room.players).map(([uid, p]) => [uid, { ...p, status: 'playing' as const, lastSeenMs: Date.now() }]),
    );
    await fs.updateDoc(ref, {
      status: 'playing', aiFill, players,
      battle: stripBattleForSync(battle), seq: 1, lastActorUid: signed.uid,
      updatedAtMs: Date.now(), updatedAt: fs.serverTimestamp(),
    });
    return { ok: true, uid: signed.uid, reason: aiFill ? '已開打（缺的人 AI 補位）。' : '人齊了，已開打。' };
  } catch (err) {
    return { ok: false, reason: `開打失敗：${errText(err)}` };
  }
}

/** 同步戰場快照：seq 必須比房間現有大才寫，避免舊狀態蓋掉新回合。 */
export async function publishRoomBattle(
  rawCode: string, battle: BattleState, seq: number,
): Promise<OnlineResult & { seq?: number }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  const myUid: string = signed.uid;
  try {
    const fs = signed.fs;
    const ref = fs.doc(signed.db, 'rooms', normalizeRoomCode(rawCode));
    let applied = false;
    await fs.runTransaction(signed.db, async (tx: any) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('房間不存在了。');
      const room = snap.data() as OnlineRoom;
      if (!room.playerUids.includes(myUid)) throw new Error('你不在這個房間裡。');
      if (seq <= (room.seq ?? 0)) return; // 舊快照不蓋新回合
      applied = true;
      tx.update(ref, {
        battle: stripBattleForSync(battle), seq, lastActorUid: myUid,
        status: battle.finished ? 'finished' : 'playing',
        updatedAtMs: Date.now(), updatedAt: fs.serverTimestamp(),
      });
    });
    return { ok: true, uid: signed.uid, seq, reason: applied ? '回合已同步給對手。' : '已有更新的回合，舊快照不覆蓋。' };
  } catch (err) {
    return { ok: false, reason: `同步失敗：${errText(err)}` };
  }
}

function stripBattleForSync(battle: BattleState): BattleState {
  // 回放步驟太大不進 Firestore（文件上限約 1MiB），戰場本體照常同步。
  const { replaySteps: _drop, ...rest } = battle;
  return rest as BattleState;
}

/** 心跳：讓對手知道你還在（45 秒沒心跳會顯示可能斷線）。 */
export async function heartbeatRoom(rawCode: string): Promise<void> {
  if (!isCloudConfigured()) return;
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return;
  try {
    await signed.fs.updateDoc(
      signed.fs.doc(signed.db, 'rooms', normalizeRoomCode(rawCode)),
      { [`players.${signed.uid}.lastSeenMs`]: Date.now(), updatedAtMs: Date.now() },
    );
  } catch { /* 心跳失敗不吵玩家，下一輪再試 */ }
}

/** 離開房間：標記 left，對手畫面會看到離開提示。 */
export async function leaveOnlineRoom(rawCode: string): Promise<OnlineResult> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    await signed.fs.updateDoc(
      signed.fs.doc(signed.db, 'rooms', normalizeRoomCode(rawCode)),
      { [`players.${signed.uid}.status`]: 'left', [`players.${signed.uid}.lastSeenMs`]: Date.now(), updatedAtMs: Date.now() },
    );
    return { ok: true, uid: signed.uid, reason: '已離開房間，對手會看到提示。' };
  } catch (err) {
    return { ok: false, reason: `離開房間失敗：${errText(err)}` };
  }
}

// ---------- 快速配對佇列 ----------

/**
 * 快速配對：先找佇列裡同條件等待的人，夠人就建房（我是房主）；
 * 不夠就把自己放進佇列等，之後用 subscribeMatchQueue 等房間碼。
 */
export async function quickMatch(rawCfg: QuickPlayConfig): Promise<OnlineResult & { room?: OnlineRoom; waiting?: boolean }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const cfg = sanitizeQuickPlayConfig(rawCfg);
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    const fs = signed.fs;
    const me: MatchQueueEntry = {
      uid: signed.uid, name: cfg.playerName, teamSize: cfg.teamSize, battleKind: cfg.battleKind,
      mapSize: cfg.mapSize, maxTurns: cfg.maxTurns, status: 'waiting', createdAtMs: Date.now(),
    };
    const q = fs.query(
      fs.collection(signed.db, 'matchQueue'),
      fs.where('status', '==', 'waiting'),
      fs.where('teamSize', '==', cfg.teamSize),
      fs.limit(30),
    );
    const snap = await fs.getDocs(q);
    const queue: MatchQueueEntry[] = [];
    snap.forEach((d: any) => queue.push(d.data() as MatchQueueEntry));
    const needed = cfg.teamSize * 2 - 1;
    const candidates = pickMatchCandidates(queue, me, Date.now(), needed);
    if (candidates.length >= needed) {
      // 配到了：建房，把候選人依序放進攻／守位置，並把大家佇列標 matched。
      const code = generateRoomCode();
      const players: Record<string, RoomPlayer> = {
        [signed.uid]: playerFromConfig(signed.uid, cfg, 'attacker', 0),
      };
      const playerUids = [signed.uid];
      candidates.forEach((c, i) => {
        const slot = i + 1;
        const side: 'attacker' | 'defender' = slot % 2 === 0 ? 'attacker' : 'defender';
        const cCfg = sanitizeQuickPlayConfig((c as unknown as { config?: QuickPlayConfig }).config ?? cfg);
        players[c.uid] = playerFromConfig(c.uid, { ...cCfg, playerName: c.name }, side, slot);
        playerUids.push(c.uid);
      });
      const room: OnlineRoom = {
        code, status: 'waiting', hostUid: signed.uid, teamSize: cfg.teamSize,
        battleKind: cfg.battleKind, mapSize: cfg.mapSize, maxTurns: cfg.maxTurns,
        playerUids, players, battle: null, seq: 0, updatedAtMs: Date.now(),
      };
      await fs.setDoc(fs.doc(signed.db, 'rooms', code), { ...room, createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp() });
      await Promise.all([
        fs.setDoc(fs.doc(signed.db, 'matchQueue', signed.uid), { ...me, status: 'matched', roomCode: code, config: cfg }),
        ...candidates.map((c) => fs.updateDoc(fs.doc(signed.db, 'matchQueue', c.uid), { status: 'matched', roomCode: code })),
      ]);
      return { ok: true, uid: signed.uid, room, reason: `配對成功！房間 ${code}，你是房主（攻方）。` };
    }
    await fs.setDoc(fs.doc(signed.db, 'matchQueue', signed.uid), { ...me, config: cfg });
    return {
      ok: true, uid: signed.uid, waiting: true,
      reason: `正在快速配對（${cfg.teamSize}對${cfg.teamSize}）：等同條件玩家加入；等太久可以按「AI 補位先開打」。`,
    };
  } catch (err) {
    return { ok: false, reason: `快速配對失敗：${errText(err)}` };
  }
}

export async function subscribeMatchQueue(
  uid: string, onEntry: (entry: MatchQueueEntry) => void, onError?: (reason: string) => void,
): Promise<{ ok: boolean; reason: string; unsubscribe?: () => void }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const cloud = await getCloudFirestore();
  if (!cloud.ok || !cloud.db || !cloud.fs) return cloud;
  const unsubscribe = cloud.fs.onSnapshot(
    cloud.fs.doc(cloud.db, 'matchQueue', uid),
    (snap: any) => { if (snap.exists()) onEntry(snap.data() as MatchQueueEntry); },
    (err: unknown) => onError?.(`配對同步中斷：${errText(err)}`),
  );
  return { ok: true, reason: '已訂閱配對佇列。', unsubscribe };
}

export async function cancelQuickMatch(): Promise<OnlineResult> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    await signed.fs.updateDoc(
      signed.fs.doc(signed.db, 'matchQueue', signed.uid),
      { status: 'cancelled' },
    );
    return { ok: true, uid: signed.uid, reason: '已取消快速配對。' };
  } catch (err) {
    return { ok: false, reason: `取消配對失敗：${errText(err)}` };
  }
}

// ---------- 第十九輪：好友在線／邀請／觀戰／房間聊天／軍團／賽季 ----------
// 全部走既有 Firebase 接線；config null 時誠實回「後台尚未設定」，
// 本地好友名單／段位計算在 utils/round19 真做，不假裝連線。

/** 更新自己的在線狀態（presence/{uid}），好友可讀。 */
export async function publishPresence(name: string, status: 'online' | 'in_room' | 'offline', roomCode?: string): Promise<OnlineResult> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  try {
    await signed.fs.setDoc(signed.fs.doc(signed.db, 'presence', signed.uid), {
      uid: signed.uid, name: name || '玩家', status,
      roomCode: roomCode ? normalizeRoomCode(roomCode) : '',
      lastSeenMs: Date.now(), updatedAt: signed.fs.serverTimestamp(),
    }, { merge: true });
    return { ok: true, uid: signed.uid, reason: `在線狀態已更新（${status}）。` };
  } catch (err) { return { ok: false, reason: `在線狀態更新失敗：${errText(err)}` }; }
}

/** 讀一位玩家的在線狀態（好友 uid）。 */
export async function readPresence(uid: string): Promise<OnlineResult & { presence?: { name: string; status: string; roomCode: string; lastSeenMs: number } }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const cloud = await getCloudFirestore();
  if (!cloud.ok || !cloud.db || !cloud.fs) return cloud;
  try {
    const snap = await cloud.fs.getDoc(cloud.fs.doc(cloud.db, 'presence', uid));
    if (!snap.exists()) return { ok: false, reason: '查不到這位玩家的在線狀態（可能還沒登入過）。' };
    return { ok: true, reason: '已讀到在線狀態。', presence: snap.data() };
  } catch (err) { return { ok: false, reason: `讀在線狀態失敗：${errText(err)}` }; }
}

/** 邀請好友進房間（invites/{toUid} 寫入邀請，對方登入後可讀）。 */
export async function inviteFriendToRoom(toUid: string, roomCode: string, fromName: string): Promise<OnlineResult> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  if (!isValidRoomCode(roomCode)) return { ok: false, reason: '房間碼不正確（6 碼英數）。' };
  try {
    await signed.fs.setDoc(signed.fs.doc(signed.db, 'invites', toUid), {
      toUid, fromUid: signed.uid, fromName: fromName || '玩家',
      roomCode: normalizeRoomCode(roomCode), atMs: Date.now(),
      updatedAt: signed.fs.serverTimestamp(),
    });
    return { ok: true, uid: signed.uid, reason: `已邀請好友加入房間 ${normalizeRoomCode(roomCode)}。` };
  } catch (err) { return { ok: false, reason: `邀請失敗：${errText(err)}` }; }
}

/** 觀戰：訂閱別人房間的戰場快照（只看不下令；需房間開放觀戰規則）。 */
export async function spectateRoom(
  rawCode: string, onRoom: (room: OnlineRoom) => void, onError?: (reason: string) => void,
): Promise<{ ok: boolean; reason: string; unsubscribe?: () => void }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  if (!isValidRoomCode(rawCode)) return { ok: false, reason: '房間碼不正確（6 碼英數）。' };
  const res = await subscribeOnlineRoom(rawCode, onRoom, onError);
  return res.ok ? { ...res, reason: '觀戰中：即時看戰場快照，不能下令。' } : res;
}

/** 房間聊天：寫入 rooms/{code}/chat 一則（參與者可讀寫，規則見 FIREBASE_SETUP.md）。 */
export async function sendRoomChat(rawCode: string, name: string, text: string): Promise<OnlineResult> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  const clean = text.trim().slice(0, 80);
  if (!clean) return { ok: false, reason: '訊息是空的。' };
  try {
    await signed.fs.addDoc(
      signed.fs.collection(signed.db, 'rooms', normalizeRoomCode(rawCode), 'chat'),
      { uid: signed.uid, name: name || '玩家', text: clean, atMs: Date.now() },
    );
    return { ok: true, uid: signed.uid, reason: '訊息已送出。' };
  } catch (err) { return { ok: false, reason: `送訊息失敗：${errText(err)}` }; }
}

/** 訂閱房間聊天（最近 30 則）。 */
export async function subscribeRoomChat(
  rawCode: string, onChat: (msgs: { name: string; text: string; atMs: number }[]) => void,
  onError?: (reason: string) => void,
): Promise<{ ok: boolean; reason: string; unsubscribe?: () => void }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const cloud = await getCloudFirestore();
  if (!cloud.ok || !cloud.db || !cloud.fs) return cloud;
  const fs = cloud.fs;
  const q = fs.query(
    fs.collection(cloud.db, 'rooms', normalizeRoomCode(rawCode), 'chat'),
    fs.orderBy('atMs', 'desc'), fs.limit(30),
  );
  const unsubscribe = fs.onSnapshot(q,
    (snap: any) => onChat(snap.docs.map((d: any) => d.data()).reverse()),
    (err: unknown) => onError?.(`聊天同步中斷：${errText(err)}`),
  );
  return { ok: true, reason: '已訂閱房間聊天。', unsubscribe };
}

/** 軍團：建立／加入雲端軍團文件（guilds/{guildId}，成員名單含自己）。 */
export async function createOrJoinCloudGuild(guildName: string, playerName: string): Promise<OnlineResult & { guildId?: string }> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  const clean = guildName.trim();
  if (!clean) return { ok: false, reason: '軍團要有名字。' };
  const guildId = clean.replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 24) || 'guild';
  try {
    const fs = signed.fs;
    const ref = fs.doc(signed.db, 'guilds', guildId);
    const snap = await fs.getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const members: string[] = Array.isArray(data.memberUids) ? data.memberUids : [];
      if (!members.includes(signed.uid)) {
        await fs.updateDoc(ref, { memberUids: [...members, signed.uid], updatedAtMs: Date.now() });
      }
      return { ok: true, uid: signed.uid, guildId, reason: `已加入雲端軍團「${data.name || clean}」（成員 ${Math.max(members.length, 1)} 人）。` };
    }
    await fs.setDoc(ref, {
      name: clean, leaderUid: signed.uid, memberUids: [signed.uid],
      memberNames: { [signed.uid]: playerName || '玩家' },
      level: 1, exp: 0, createdAtMs: Date.now(), updatedAtMs: Date.now(),
    });
    return { ok: true, uid: signed.uid, guildId, reason: `雲端軍團「${clean}」建立完成，你是團長。` };
  } catch (err) { return { ok: false, reason: `軍團操作失敗：${errText(err)}` }; }
}

/** 賽季積分上傳（season/{seasonId}_{uid}，只寫自己，積分上限檢查）。 */
export async function submitSeasonPoints(seasonId: string, points: number, playerName: string): Promise<OnlineResult> {
  if (!isCloudConfigured()) return { ok: false, reason: ONLINE_NOT_CONFIGURED };
  const signed = await ensureOnlineIdentity();
  if (!signed.ok || !signed.db || !signed.uid || !signed.fs) return signed;
  const cleanPoints = Math.max(0, Math.min(100000, Math.round(points || 0)));
  try {
    await signed.fs.setDoc(signed.fs.doc(signed.db, 'season', `${seasonId}_${signed.uid}`), {
      uid: signed.uid, seasonId, points: cleanPoints, name: playerName || '玩家',
      updatedAtMs: Date.now(), updatedAt: signed.fs.serverTimestamp(),
    }, { merge: true });
    return { ok: true, uid: signed.uid, reason: `賽季積分 ${cleanPoints} 已上傳。` };
  } catch (err) { return { ok: false, reason: `賽季積分上傳失敗：${errText(err)}` }; }
}
