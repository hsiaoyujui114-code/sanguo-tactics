// 第十一輪：真人連線客戶端工具（配合 server/index.mjs）。
//
// 伺服器訊息協定：
// - 客戶端 → 伺服器：join / state_sync（完整狀態快照）/ action（玩家行動）
//   / state_request（要目前快照）/ chat / march / battle_result / presence / ping
// - 伺服器 → 客戶端：presence（在線名單）/ state_sync（別人的快照，帶伺服器 seq）
//   / state_snapshot（join 後自動送、或回 state_request）/ state_ack（自己的快照序號）
//   / action（別人的行動）/ chat / system / room_full / error / pong
//
// seq 由伺服器遞增發放；客戶端記住已套用的最大 seq，舊的（<= 已套用）一律不套用，
// 避免亂序／重送的快照把新戰局蓋回去。
//
// 誠實原則：這裡只是客戶端工具。公開伺服器要 Alan 自己的主機帳號部署
// server/index.mjs 之後才有網址可連；沒部署前只能連本機 ws://localhost:8787
// （npm run server）雙開測試。這個工具不會假裝連上了不存在的伺服器，
// 連不上就走 onError / onClose 回報。

export interface MultiplayerAction {
  actionType: string;
  payload?: unknown;
}

export interface MultiplayerClientOptions {
  /** WebSocket 網址，例如 ws://localhost:8787（本機）或部署後的 wss://… */
  url: string;
  roomCode: string;
  faction: string;
  /** 開房人數上限（只有第一位加入者送的值有效，伺服器夾在 2–12）。 */
  maxPlayers?: number;
  /** 收到別人的完整狀態快照（已通過 seq 去重）。state 是對方送的整局狀態物件。 */
  onState?: (state: unknown, seq: number, senderFaction?: string) => void;
  /** 收到別人的玩家行動。 */
  onAction?: (action: MultiplayerAction, senderFaction?: string) => void;
  /** 在線名單更新（players 是各玩家的 faction）。 */
  onPresence?: (players: string[], count: number) => void;
  /** 連線錯誤／伺服器回的 error／房間已滿。 */
  onError?: (message: string) => void;
  onChat?: (message: string, senderFaction?: string) => void;
  onSystem?: (message: string) => void;
  onOpen?: () => void;
  onClose?: () => void;
  /**
   * WebSocket 建構子，預設用瀏覽器全域 WebSocket。
   * Node 測試時可注入 ws 套件的 WebSocket 來實測雙客戶端同步。
   */
  WebSocketImpl?: unknown;
}

export interface MultiplayerClient {
  /** 送完整狀態快照給同房間其他人。回傳是否已送出或排入待送佇列。 */
  sendState: (state: unknown) => boolean;
  /** 送玩家行動給同房間其他人。 */
  sendAction: (action: MultiplayerAction) => boolean;
  /** 向伺服器要目前房間的完整狀態快照（回來走 onState）。 */
  requestState: () => boolean;
  /** 送聊天訊息（沿用既有 chat 協定）。 */
  sendChat: (message: string) => boolean;
  close: () => void;
  isOpen: () => boolean;
  /** 目前已套用的最大快照 seq（0 = 還沒收到／送出過快照）。 */
  lastSeq: () => number;
}

// ---------- 純函式（可單元測試） ----------

/** 新快照的 seq 比已套用的大才套用；相等（重送）或更小（亂序舊訊息）都不套用。 */
export function shouldApplySeq(lastSeq: number, nextSeq: number): boolean {
  return (
    typeof lastSeq === 'number' &&
    typeof nextSeq === 'number' &&
    Number.isFinite(lastSeq) &&
    Number.isFinite(nextSeq) &&
    nextSeq > lastSeq
  );
}

export type MultiplayerMessage = { type: string } & Record<string, unknown>;

/** 把訊息物件編成 JSON 字串。格式不對（不是物件／沒有 type 字串）直接拋 TypeError。 */
export function encodeMessage(msg: MultiplayerMessage): string {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string' || !msg.type) {
    throw new TypeError('訊息必須是帶 type 字串欄位的物件');
  }
  return JSON.stringify(msg);
}

/**
 * 解析收到的原始訊息（字串／Uint8Array／ArrayBuffer 都可）。
 * 不是合法 JSON、或不是帶 type 字串的物件，一律回 null，不拋錯。
 */
export function decodeMessage(raw: unknown): MultiplayerMessage | null {
  let text: string;
  if (typeof raw === 'string') {
    text = raw;
  } else if (raw instanceof ArrayBuffer) {
    text = new TextDecoder().decode(raw);
  } else if (ArrayBuffer.isView(raw)) {
    text = new TextDecoder().decode(raw as ArrayBufferView);
  } else {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const msg = parsed as Record<string, unknown>;
  if (typeof msg.type !== 'string' || !msg.type) return null;
  return msg as MultiplayerMessage;
}

export function buildJoinMessage(roomCode: string, faction: string, maxPlayers?: number): MultiplayerMessage {
  const msg: MultiplayerMessage = { type: 'join', roomCode, faction };
  if (typeof maxPlayers === 'number' && Number.isFinite(maxPlayers)) msg.maxPlayers = maxPlayers;
  return msg;
}

export function buildStateSyncMessage(state: unknown): MultiplayerMessage {
  return { type: 'state_sync', state };
}

export function buildActionMessage(action: MultiplayerAction): MultiplayerMessage {
  return { type: 'action', actionType: action.actionType, payload: action.payload ?? null };
}

export function buildStateRequestMessage(): MultiplayerMessage {
  return { type: 'state_request' };
}

// ---------- 客戶端 ----------

interface SocketLike {
  readyState: number;
  send: (data: string) => void;
  close: () => void;
  addEventListener?: (event: string, handler: (ev: unknown) => void) => void;
  onopen?: (() => void) | null;
  onmessage?: ((ev: { data: unknown }) => void) | null;
  onerror?: (() => void) | null;
  onclose?: (() => void) | null;
}

const WS_OPEN = 1;
const MAX_PENDING = 100;

export function createMultiplayerClient(options: MultiplayerClientOptions): MultiplayerClient {
  const url = String(options?.url ?? '').trim();
  const roomCode = String(options?.roomCode ?? '').trim().toUpperCase();
  const faction = String(options?.faction ?? '').trim().toLowerCase() || 'neutral';
  if (!url) throw new TypeError('createMultiplayerClient 需要 url（例如 ws://localhost:8787）');
  if (!roomCode) throw new TypeError('createMultiplayerClient 需要 roomCode');

  const Impl =
    (options.WebSocketImpl as (new (url: string) => SocketLike) | undefined) ??
    (globalThis as { WebSocket?: new (url: string) => SocketLike }).WebSocket;
  if (!Impl) {
    throw new TypeError('這個環境沒有 WebSocket，無法建立多人連線');
  }

  let socket: SocketLike | null = null;
  let closedByUs = false;
  let appliedSeq = 0;
  // 連線還沒 open 前送的訊息先排隊，open 後依序送出（join 一定最先）。
  // state_sync 只保留最新一份，舊快照沒必要補送。
  let pending: MultiplayerMessage[] = [];

  const callSafely = (fn: (() => void) | undefined) => {
    if (!fn) return;
    try {
      fn();
    } catch (err) {
      // 回呼出錯不要拖垮 socket 訊息處理。
      console.error('[多人連線] 回呼處理出錯：', err);
    }
  };

  const rawSend = (msg: MultiplayerMessage): boolean => {
    if (!socket || socket.readyState !== WS_OPEN) return false;
    try {
      socket.send(encodeMessage(msg));
      return true;
    } catch {
      return false;
    }
  };

  const enqueueOrSend = (msg: MultiplayerMessage): boolean => {
    if (closedByUs) return false;
    if (rawSend(msg)) return true;
    if (msg.type === 'state_sync') {
      pending = pending.filter((m) => m.type !== 'state_sync');
    }
    if (pending.length >= MAX_PENDING) pending.shift();
    pending.push(msg);
    return true;
  };

  const handleMessage = (raw: unknown) => {
    const msg = decodeMessage(raw);
    if (!msg) return; // 壞訊息直接忽略，不讓它弄壞遊戲
    switch (msg.type) {
      case 'state_sync':
      case 'state_snapshot': {
        const seq = typeof msg.seq === 'number' ? msg.seq : NaN;
        // state 為 null = 房間還沒有快照（等房主送第一份），不套用、也不推進 seq。
        if (!msg.state || typeof msg.state !== 'object') return;
        if (!shouldApplySeq(appliedSeq, seq)) return;
        appliedSeq = seq;
        callSafely(() =>
          options.onState?.(
            msg.state,
            seq,
            typeof msg.senderFaction === 'string' ? msg.senderFaction : undefined,
          ),
        );
        return;
      }
      case 'state_ack': {
        // 自己送的快照被伺服器收下並編了 seq：推進自己的序號，不觸發 onState。
        const seq = typeof msg.seq === 'number' ? msg.seq : NaN;
        if (shouldApplySeq(appliedSeq, seq)) appliedSeq = seq;
        return;
      }
      case 'action': {
        if (typeof msg.actionType !== 'string' || !msg.actionType) return;
        callSafely(() =>
          options.onAction?.(
            { actionType: msg.actionType as string, payload: msg.payload ?? undefined },
            typeof msg.senderFaction === 'string' ? msg.senderFaction : undefined,
          ),
        );
        return;
      }
      case 'presence': {
        const players = Array.isArray(msg.players)
          ? msg.players.filter((p): p is string => typeof p === 'string')
          : [];
        const count = typeof msg.count === 'number' ? msg.count : players.length;
        callSafely(() => options.onPresence?.(players, count));
        return;
      }
      case 'chat': {
        if (typeof msg.message === 'string') {
          callSafely(() =>
            options.onChat?.(
              msg.message as string,
              typeof msg.senderFaction === 'string' ? msg.senderFaction : undefined,
            ),
          );
        }
        return;
      }
      case 'system': {
        if (typeof msg.message === 'string') {
          callSafely(() => options.onSystem?.(msg.message as string));
        }
        return;
      }
      case 'room_full': {
        callSafely(() => options.onError?.('房間已滿，無法加入此房間，請換一個房間代碼再試。'));
        return;
      }
      case 'error': {
        callSafely(() =>
          options.onError?.(typeof msg.message === 'string' ? msg.message : '伺服器回報錯誤'),
        );
        return;
      }
      default:
        // pong 與其他不認識的類型：忽略（march / battle_result 等舊協定
        // 目前由 App.tsx 自己的連線處理；整合時可改走 onAction 或另加回呼）。
        return;
    }
  };

  socket = new Impl(url);
  const onOpen = () => {
    rawSend(buildJoinMessage(roomCode, faction, options.maxPlayers));
    const queued = pending;
    pending = [];
    for (const msg of queued) rawSend(msg);
    callSafely(options.onOpen);
  };
  const onMessage = (ev: unknown) => {
    const data = (ev as { data?: unknown })?.data ?? ev;
    handleMessage(data);
  };
  const onError = () => {
    if (!closedByUs) callSafely(() => options.onError?.('多人連線發生錯誤（伺服器可能未啟動或網址不對）'));
  };
  const onClose = () => {
    pending = [];
    if (!closedByUs) callSafely(options.onClose);
  };
  if (typeof socket.addEventListener === 'function') {
    socket.addEventListener('open', onOpen);
    socket.addEventListener('message', onMessage);
    socket.addEventListener('error', onError);
    socket.addEventListener('close', onClose);
  } else {
    socket.onopen = onOpen;
    socket.onmessage = onMessage;
    socket.onerror = onError;
    socket.onclose = onClose;
  }

  return {
    sendState: (state) => enqueueOrSend(buildStateSyncMessage(state)),
    sendAction: (action) => {
      if (!action || typeof action.actionType !== 'string' || !action.actionType) return false;
      return enqueueOrSend(buildActionMessage(action));
    },
    requestState: () => enqueueOrSend(buildStateRequestMessage()),
    sendChat: (message) => enqueueOrSend({ type: 'chat', message: String(message ?? '') }),
    close: () => {
      closedByUs = true;
      pending = [];
      try {
        socket?.close();
      } catch {
        // 忽略
      }
      socket = null;
    },
    isOpen: () => !!socket && socket.readyState === WS_OPEN,
    lastSeq: () => appliedSeq,
  };
}
