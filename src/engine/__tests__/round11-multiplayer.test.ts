// 第十一輪測試（子任務 B）：多人連線。
// 純函式（seq／encode／decode／訊息建構）＋真的用 child_process 啟動
// server/index.mjs 在隨機 port，用兩個 createMultiplayerClient（注入 ws 套件）
// 實測雙客戶端狀態同步、action 廣播、新加入者自動收到快照、
// 以及伺服器的白名單驗證與訊息大小上限。測完關閉 server。
//
// 注意：專案沒有 @types/node（不為測試新增依賴），node: 模組與 ws 套件
// 沒有型別，所以下面 import 加 @ts-ignore；vitest 執行期照常載入。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildActionMessage,
  buildJoinMessage,
  buildStateRequestMessage,
  buildStateSyncMessage,
  createMultiplayerClient,
  decodeMessage,
  encodeMessage,
  shouldApplySeq,
  type MultiplayerAction,
  type MultiplayerClient,
} from '../../utils/multiplayer';

// @ts-ignore 沒有 @types/node，執行期由 vitest/node 載入
import { spawn } from 'node:child_process';
// @ts-ignore 沒有 @types/node，執行期由 vitest/node 載入
import { createServer } from 'node:net';
// @ts-ignore ws 套件沒有附型別，執行期由 node 載入
import WsWebSocket from 'ws';

// ---------- 純函式 ----------

describe('multiplayer 純函式', () => {
  it('shouldApplySeq：新 seq 套用、舊／同 seq 不套用', () => {
    expect(shouldApplySeq(0, 1)).toBe(true);
    expect(shouldApplySeq(4, 5)).toBe(true);
    expect(shouldApplySeq(5, 5)).toBe(false);
    expect(shouldApplySeq(5, 3)).toBe(false);
  });

  it('encodeMessage / decodeMessage 來回一致', () => {
    const msg = buildStateSyncMessage({ turn: 3, cities: ['luoyang'] });
    const decoded = decodeMessage(encodeMessage(msg));
    expect(decoded).toEqual({ type: 'state_sync', state: { turn: 3, cities: ['luoyang'] } });
  });

  it('decodeMessage 防呆：壞 JSON／非物件／缺 type 一律回 null', () => {
    expect(decodeMessage('不是 JSON')).toBeNull();
    expect(decodeMessage('[1,2,3]')).toBeNull();
    expect(decodeMessage('{"state":{}}')).toBeNull();
    expect(decodeMessage('{"type":123}')).toBeNull();
    expect(decodeMessage(123)).toBeNull();
    expect(decodeMessage(null)).toBeNull();
    expect(decodeMessage(new TextEncoder().encode('{"type":"ping"}'))).toEqual({ type: 'ping' });
  });

  it('encodeMessage 格式不對拋 TypeError', () => {
    expect(() => encodeMessage({} as never)).toThrow(TypeError);
    expect(() => encodeMessage(null as never)).toThrow(TypeError);
  });

  it('訊息建構函式形狀正確', () => {
    expect(buildJoinMessage('ABC', 'wei', 4)).toEqual({
      type: 'join',
      roomCode: 'ABC',
      faction: 'wei',
      maxPlayers: 4,
    });
    expect(buildJoinMessage('ABC', 'wei')).toEqual({ type: 'join', roomCode: 'ABC', faction: 'wei' });
    expect(buildActionMessage({ actionType: 'march', payload: { to: 'x' } })).toEqual({
      type: 'action',
      actionType: 'march',
      payload: { to: 'x' },
    });
    expect(buildStateRequestMessage()).toEqual({ type: 'state_request' });
  });

  it('createMultiplayerClient 缺 url／roomCode 拋 TypeError', () => {
    expect(() => createMultiplayerClient({ url: '', roomCode: 'A', faction: 'wei' })).toThrow(TypeError);
    expect(() => createMultiplayerClient({ url: 'ws://localhost:1', roomCode: '', faction: 'wei' })).toThrow(
      TypeError,
    );
  });
});

// ---------- 本地 server 雙客戶端實測 ----------

const proc = (globalThis as unknown as { process: { cwd: () => string; env: Record<string, string> } }).process;

let serverProc: { kill: () => void } | null = null;
let serverUrl = '';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port as number;
      srv.close(() => resolve(port));
    });
  });
}

async function waitFor(cond: () => boolean, label: string, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error(`等待逾時：${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

beforeAll(async () => {
  const port = await getFreePort();
  serverUrl = `ws://127.0.0.1:${port}`;
  const child = spawn(proc.env.NODE_BINARY || 'node', [`${proc.cwd()}/server/index.mjs`], {
    env: { ...proc.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProc = child;
  let out = '';
  child.stdout.on('data', (d: unknown) => {
    out += String(d);
  });
  child.stderr.on('data', (d: unknown) => {
    out += String(d);
  });
  await waitFor(() => out.includes('伺服器已啟動'), `server 啟動（輸出：${out}）`, 10000);
}, 15000);

afterAll(() => {
  serverProc?.kill();
  serverProc = null;
});

describe('本地雙客戶端同步（真的連 server/index.mjs）', () => {
  it(
    'state_sync 廣播、action 廣播、新加入者自動收到快照、seq 去重',
    async () => {
      const aStates: Array<{ state: unknown; seq: number; from?: string }> = [];
      const bStates: Array<{ state: unknown; seq: number; from?: string }> = [];
      const aActions: Array<{ action: MultiplayerAction; from?: string }> = [];
      const bPresence: string[][] = [];
      const clients: MultiplayerClient[] = [];
      try {
        const a = createMultiplayerClient({
          url: serverUrl,
          roomCode: 'R11SYNC',
          faction: 'wei',
          WebSocketImpl: WsWebSocket,
          onState: (state, seq, from) => aStates.push({ state, seq, from }),
          onAction: (action, from) => aActions.push({ action, from }),
        });
        clients.push(a);
        const b = createMultiplayerClient({
          url: serverUrl,
          roomCode: 'R11SYNC',
          faction: 'shu',
          WebSocketImpl: WsWebSocket,
          onState: (state, seq, from) => bStates.push({ state, seq, from }),
          onPresence: (players) => bPresence.push(players),
        });
        clients.push(b);

        // 兩人都進房後，presence 顯示 2 人。
        await waitFor(() => bPresence.some((p) => p.length === 2), 'presence 2 人');
        expect(b.isOpen()).toBe(true);

        // A 送完整狀態快照 → B 收到 seq=1；A 自己不收到自己的快照，但 ack 推進 seq。
        expect(a.sendState({ turn: 3, note: '第一份' })).toBe(true);
        await waitFor(() => bStates.length === 1, 'B 收到第一份快照');
        expect(bStates[0].seq).toBe(1);
        expect(bStates[0].from).toBe('wei');
        expect(bStates[0].state).toMatchObject({ turn: 3 });
        await waitFor(() => a.lastSeq() === 1, 'A 收到 state_ack');
        expect(aStates).toHaveLength(0);

        // B 送玩家行動 → A 收到，B 自己不收到。
        expect(b.sendAction({ actionType: 'march', payload: { toNodeId: 'luoyang', troops: 5000 } })).toBe(true);
        await waitFor(() => aActions.length === 1, 'A 收到 B 的 action');
        expect(aActions[0].action).toEqual({
          actionType: 'march',
          payload: { toNodeId: 'luoyang', troops: 5000 },
        });
        expect(aActions[0].from).toBe('shu');

        // B 送新快照 → A 收到 seq=2。
        b.sendState({ turn: 4, note: '第二份' });
        await waitFor(() => aStates.length === 1, 'A 收到第二份快照');
        expect(aStates[0].seq).toBe(2);
        expect(aStates[0].state).toMatchObject({ turn: 4 });

        // C 中途加入 → 自動收到目前快照（seq=2、turn=4），不用自己要求。
        const cStates: Array<{ state: unknown; seq: number }> = [];
        const c = createMultiplayerClient({
          url: serverUrl,
          roomCode: 'R11SYNC',
          faction: 'wu',
          WebSocketImpl: WsWebSocket,
          onState: (state, seq) => cStates.push({ state, seq }),
        });
        clients.push(c);
        await waitFor(() => cStates.length === 1, 'C 加入自動收到快照');
        expect(cStates[0].seq).toBe(2);
        expect(cStates[0].state).toMatchObject({ turn: 4 });

        // C 再主動 state_request：伺服器回同一份 seq=2，客戶端去重不重複套用。
        c.requestState();
        await new Promise((r) => setTimeout(r, 400));
        expect(cStates).toHaveLength(1);
        expect(c.lastSeq()).toBe(2);
      } finally {
        for (const client of clients) client.close();
      }
    },
    20000,
  );

  it(
    '伺服器白名單與欄位驗證：不支援類型／壞 action／壞 state 都回 error 不廣播',
    async () => {
      const rawA = new WsWebSocket(serverUrl);
      const rawB = new WsWebSocket(serverUrl);
      const aMsgs: Array<Record<string, unknown>> = [];
      const bMsgs: Array<Record<string, unknown>> = [];
      rawA.on('message', (d: unknown) => aMsgs.push(JSON.parse(String(d))));
      rawB.on('message', (d: unknown) => bMsgs.push(JSON.parse(String(d))));
      try {
        await Promise.all([
          new Promise((r) => rawA.once('open', r)),
          new Promise((r) => rawB.once('open', r)),
        ]);
        rawA.send(JSON.stringify({ type: 'join', roomCode: 'R11GUARD', faction: 'wei' }));
        rawB.send(JSON.stringify({ type: 'join', roomCode: 'R11GUARD', faction: 'shu' }));
        await waitFor(
          () => bMsgs.some((m) => m.type === 'presence' && m.count === 2),
          '兩人進房',
        );

        rawA.send(JSON.stringify({ type: 'hack_the_game', payload: {} }));
        rawA.send(JSON.stringify({ type: 'action', actionType: 'bad type!', payload: {} }));
        rawA.send(JSON.stringify({ type: 'state_sync', state: '不是物件' }));
        await waitFor(() => aMsgs.filter((m) => m.type === 'error').length >= 3, '三個 error 回覆');
        // B 沒收到任何 action / state_sync 廣播。
        expect(bMsgs.some((m) => m.type === 'action')).toBe(false);
        expect(bMsgs.some((m) => m.type === 'state_sync')).toBe(false);

        // 合法 action 照常廣播，且伺服器不採信客戶端自帶的 seq 偽造 state。
        rawA.send(JSON.stringify({ type: 'action', actionType: 'end_turn', payload: { turn: 5 } }));
        await waitFor(() => bMsgs.some((m) => m.type === 'action'), 'B 收到合法 action');
        rawA.send(JSON.stringify({ type: 'state_sync', seq: 99999, state: { turn: 5 } }));
        await waitFor(() => bMsgs.some((m) => m.type === 'state_sync'), 'B 收到 state_sync');
        const sync = bMsgs.find((m) => m.type === 'state_sync');
        expect(sync?.seq).toBe(1); // 伺服器發的 seq，不是客戶端偽造的 99999
      } finally {
        rawA.close();
        rawB.close();
      }
    },
    20000,
  );

  it(
    '訊息大小上限：一般訊息 >64KB 斷開，state_sync 可到 512KB',
    async () => {
      // 一般訊息（chat）塞 100KB → 伺服器斷開。
      const big = new WsWebSocket(serverUrl);
      try {
        await new Promise((r) => big.once('open', r));
        big.send(JSON.stringify({ type: 'join', roomCode: 'R11SIZE', faction: 'wei' }));
        await new Promise((r) => setTimeout(r, 200));
        const closed = new Promise((r) => big.once('close', r));
        big.send(JSON.stringify({ type: 'chat', message: 'x'.repeat(100 * 1024) }));
        await Promise.race([
          closed,
          new Promise((_, reject) => setTimeout(() => reject(new Error('超大 chat 沒有被斷開')), 5000)),
        ]);
      } finally {
        try {
          big.close();
        } catch {
          // 已斷開
        }
      }

      // state_sync 塞 100KB 快照 → 接受（ack seq=1），同房間的人也收到。
      const sender = new WsWebSocket(serverUrl);
      const receiver = new WsWebSocket(serverUrl);
      const senderMsgs: Array<Record<string, unknown>> = [];
      const receiverMsgs: Array<Record<string, unknown>> = [];
      sender.on('message', (d: unknown) => senderMsgs.push(JSON.parse(String(d))));
      receiver.on('message', (d: unknown) => receiverMsgs.push(JSON.parse(String(d))));
      try {
        await Promise.all([
          new Promise((r) => sender.once('open', r)),
          new Promise((r) => receiver.once('open', r)),
        ]);
        sender.send(JSON.stringify({ type: 'join', roomCode: 'R11SIZE2', faction: 'wei' }));
        receiver.send(JSON.stringify({ type: 'join', roomCode: 'R11SIZE2', faction: 'shu' }));
        await waitFor(
          () => receiverMsgs.some((m) => m.type === 'presence' && m.count === 2),
          '兩人進房（大小測試）',
        );
        sender.send(
          JSON.stringify({ type: 'state_sync', state: { turn: 1, padding: 'y'.repeat(100 * 1024) } }),
        );
        await waitFor(() => senderMsgs.some((m) => m.type === 'state_ack'), '大快照被接受（ack）');
        await waitFor(() => receiverMsgs.some((m) => m.type === 'state_sync'), '同房間收到大快照');
      } finally {
        sender.close();
        receiver.close();
      }
    },
    20000,
  );
});
