import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8787);
// 預設每房間最多 6 人；join 訊息帶 maxPlayers 時以該值為準（夾在 2–12 之間）。
const DEFAULT_MAX_PLAYERS = 6;
const MIN_MAX_PLAYERS = 2;
const MAX_MAX_PLAYERS = 12;
// 單則訊息上限 64KB，超過直接斷開。
const MAX_MESSAGE_BYTES = 64 * 1024;
// 例外：state_sync 帶的是整局完整狀態快照（城池／武將／經濟／行軍…），
// 64KB 很容易不夠，所以只有 state_sync 放寬到 512KB，其餘訊息維持 64KB。
const MAX_STATE_MESSAGE_BYTES = 512 * 1024;
// 心跳：每 30 秒 ping 一次，60 秒內沒回 pong 就斷開。
const HEARTBEAT_INTERVAL_MS = 30 * 1000;

// 客戶端送來的 faction 只接受這幾種，其餘一律視為 neutral。
const VALID_FACTIONS = new Set(['wei', 'shu', 'wu', 'qun', 'nanman', 'neutral']);

// maxPayload 在協定層先擋掉超過 state_sync 上限的訊息，避免先收進記憶體才檢查。
const wss = new WebSocketServer({ port: PORT, maxPayload: MAX_STATE_MESSAGE_BYTES });

/**
 * 房間狀態：members/maxPlayers 之外，state 是最後一份完整狀態快照（state_sync 寫入），
 * seq 是伺服器給快照的遞增序號（客戶端用它去重：舊 seq 不套用），
 * stateSenderFaction 記快照是誰送的，給新加入者看。
 * @type {Map<string, { members: Set<import('ws').WebSocket>, maxPlayers: number, state: object|null, seq: number, stateSenderFaction: string|null }>}
 */
const rooms = new Map();

// 心跳：定期 ping 全部連線，沒回 pong 的視為斷線，terminate 後由 close 事件清理房間。
const heartbeat = setInterval(() => {
  wss.clients.forEach((client) => {
    if (client.isAlive === false) {
      client.terminate();
      return;
    }
    client.isAlive = false;
    try {
      client.ping();
    } catch {
      client.terminate();
    }
  });
}, HEARTBEAT_INTERVAL_MS);
heartbeat.unref?.();
wss.on('close', () => clearInterval(heartbeat));
wss.on('error', (err) => {
  console.error('[三國戰棋] 伺服器錯誤：', err);
});

wss.on('connection', (ws) => {
  let currentRoom = null;
  let currentFaction = null;
  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  // 單一 socket 出錯只記 log，不要拖垮整個進程。
  ws.on('error', (err) => {
    console.error('[三國戰棋] 連線錯誤：', err);
  });

  const sendError = (message) => {
    if (ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify({ type: 'error', message }));
    } catch {
      // 傳不出去就算了，不要因此拋出
    }
  };

  // 第四輪：多人真正同步——在線名單。房間裡每個人是誰、幾個人在線，
  // 加入／離開／打招呼時都廣播一次 presence，客戶端 HUD 顯示在線人數。
  const broadcastPresence = (code) => {
    const room = rooms.get(code);
    if (!room) return;
    const players = [...room.members].map((m) => m.currentFaction || 'neutral');
    broadcast(code, { type: 'presence', roomCode: code, players, count: players.length });
  };

  // 第十一輪：把房間目前的完整狀態快照送給「這一個」連線（新加入者／state_request）。
  // 還沒有任何快照時 state 為 null、seq 為 0，客戶端就知道要等房主送第一份。
  const sendSnapshot = (code) => {
    const room = rooms.get(code);
    if (!room || ws.readyState !== 1) return;
    try {
      ws.send(
        JSON.stringify({
          type: 'state_snapshot',
          roomCode: code,
          seq: room.seq,
          state: room.state,
          senderFaction: room.stateSenderFaction,
        }),
      );
    } catch {
      // 傳不出去就算了，不要因此拋出
    }
  };

  const leaveRoom = () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    const faction = currentFaction;
    const code = currentRoom;
    currentRoom = null;
    currentFaction = null;
    ws.currentFaction = null;
    if (!room) return;
    room.members.delete(ws);
    if (room.members.size === 0) {
      rooms.delete(code);
    } else {
      broadcast(code, {
        type: 'system',
        roomCode: code,
        players: room.members.size,
        message: `玩家（${faction}）離開房間（剩餘 ${room.members.size} 人在線）`,
      });
      broadcastPresence(code);
    }
  };

  ws.on('message', (raw) => {
    const byteLength = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(String(raw));
    // 超過 state_sync 上限（512KB）的訊息直接斷開，不解析、不回覆。
    // （協定層 maxPayload 已先擋一層，這裡是第二層防呆。）
    if (byteLength > MAX_STATE_MESSAGE_BYTES) {
      console.error(`[三國戰棋] 訊息過大（${byteLength} bytes），斷開連線`);
      ws.terminate();
      return;
    }

    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendError('訊息不是合法 JSON');
      return;
    }
    // 訊息必須是物件且有 type 字串欄位，否則忽略並回 error。
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') {
      sendError('訊息格式錯誤：需要有 type 字串欄位');
      return;
    }
    // 一般訊息維持 64KB 上限；只有 state_sync（完整狀態快照）可到 512KB。
    // 要先解析出 type 才知道適用哪個上限，所以大小檢查分兩段。
    if (byteLength > MAX_MESSAGE_BYTES && msg.type !== 'state_sync') {
      console.error(`[三國戰棋] 訊息過大（${byteLength} bytes，type=${msg.type}），斷開連線`);
      ws.terminate();
      return;
    }

    if (msg.type === 'join') {
      // 房間代碼就是房間 key：沿用現有 join 訊息的 roomCode 欄位，
      // 也接受 room 欄位（任務書寫法），缺一不可。
      const code = String(msg.roomCode ?? msg.room ?? '').trim().toUpperCase();
      if (!code) {
        sendError('加入房間需要房間代碼');
        return;
      }

      // 不信任客戶端送來的 faction：白名單以外一律用 neutral 代替並寫 log。
      // 沒送 faction 也視為不合法，同樣用 neutral（原本預設是 wei）。
      const faction = String(msg.faction ?? '').trim().toLowerCase();
      if (VALID_FACTIONS.has(faction)) {
        currentFaction = faction;
      } else {
        console.log(`[三國戰棋] 房間 ${code}：不合法的 faction「${msg.faction}」，改用 neutral`);
        currentFaction = 'neutral';
      }

      // 已在同一房間：只更新 faction，不重複加入、不重發系統訊息。
      if (currentRoom === code) return;
      // 換房間：先離開舊房間（會發離開訊息、空房就刪房間）。
      if (currentRoom) leaveRoom();

      let room = rooms.get(code);
      if (!room) {
        // 房間由第一位加入者決定人數上限；之後加入者帶的 maxPlayers 不改上限。
        const requested = Number(msg.maxPlayers);
        const maxPlayers = Number.isFinite(requested)
          ? Math.min(MAX_MAX_PLAYERS, Math.max(MIN_MAX_PLAYERS, Math.floor(requested)))
          : DEFAULT_MAX_PLAYERS;
        room = { members: new Set(), maxPlayers, state: null, seq: 0, stateSenderFaction: null };
        rooms.set(code, room);
      }

      if (room.members.size >= room.maxPlayers) {
        // 滿房：回 room_full 給申請者並關閉其連線（不加入房間）。
        try {
          ws.send(JSON.stringify({ type: 'room_full', room: code, roomCode: code }), () => ws.close());
        } catch {
          ws.close();
        }
        return;
      }

      currentRoom = code;
      ws.currentFaction = currentFaction;
      room.members.add(ws);

      broadcast(code, {
        type: 'system',
        roomCode: code,
        players: room.members.size,
        message: `玩家（${currentFaction}）加入房間 ${code}（目前 ${room.members.size} 人在線）`,
      });
      broadcastPresence(code);
      // 第十一輪：新加入者自動收到房間已有的完整狀態快照，不用再另外要求；
      // 還沒有快照（state=null）也照送，讓客戶端知道要等房主送第一份。
      sendSnapshot(code);
    } else if (currentRoom) {
      // 第四輪：只轉發白名單內的同步訊息，其他一律擋掉並回 error。
      // march（行軍）與 battle_result（戰鬥結果）要先驗欄位：缺欄位、兵數離譜、
      // 勢力不在白名單就不轉發，避免有人用假訊息改別人的戰局。
      const ALLOWED_TYPES = new Set([
        'chat',
        'system',
        'march',
        'battle_result',
        'presence',
        'ping',
        // 第十一輪：完整狀態同步三件套。
        'state_sync',
        'action',
        'state_request',
      ]);
      if (!ALLOWED_TYPES.has(msg.type)) {
        sendError(`不支援的訊息類型：${msg.type}`);
        return;
      }
      if (msg.type === 'ping') {
        try {
          ws.send(JSON.stringify({ type: 'pong', roomCode: currentRoom }));
        } catch {
          // 忽略
        }
        return;
      }
      if (msg.type === 'presence') {
        broadcastPresence(currentRoom);
        return;
      }
      // 第十一輪：完整狀態快照。房主（或任一玩家）送整局狀態，伺服器存進房間、
      // seq 遞增後廣播給其他人；seq 一律由伺服器發，客戶端送來的 seq 不採信，
      // 避免有人用超大 seq 讓之後的真快照全被客戶端當舊訊息丟掉。
      if (msg.type === 'state_sync') {
        const room = rooms.get(currentRoom);
        if (!room) {
          sendError('房間不存在，無法同步狀態');
          return;
        }
        if (!msg.state || typeof msg.state !== 'object' || Array.isArray(msg.state)) {
          sendError('state_sync 需要 state 物件（完整狀態快照）');
          return;
        }
        room.state = msg.state;
        room.seq += 1;
        room.stateSenderFaction = currentFaction;
        broadcast(
          currentRoom,
          {
            type: 'state_sync',
            roomCode: currentRoom,
            seq: room.seq,
            state: room.state,
            senderFaction: currentFaction,
          },
          ws,
        );
        // 回 ack 告訴發送者這份快照的 seq，發送者才知道自己的序號推進到哪。
        try {
          ws.send(JSON.stringify({ type: 'state_ack', roomCode: currentRoom, seq: room.seq }));
        } catch {
          // 忽略
        }
        return;
      }
      // 第十一輪：玩家行動（增量同步）。驗證 actionType 形狀後廣播給其他人，
      // payload 原樣轉發（行動內容由遊戲端解讀，伺服器不猜語意）。
      if (msg.type === 'action') {
        const ok =
          typeof msg.actionType === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(msg.actionType);
        if (!ok) {
          sendError('action 需要合法的 actionType（1–64 字元英數／底線／連字號）');
          return;
        }
        broadcast(
          currentRoom,
          {
            type: 'action',
            roomCode: currentRoom,
            actionType: msg.actionType,
            payload: msg.payload ?? null,
            senderFaction: currentFaction,
          },
          ws,
        );
        return;
      }
      // 第十一輪：新加入者（或重連者）主動要目前的完整狀態快照。
      if (msg.type === 'state_request') {
        sendSnapshot(currentRoom);
        return;
      }
      if (msg.type === 'march') {
        const ok =
          typeof msg.fromNodeId === 'string' &&
          typeof msg.toNodeId === 'string' &&
          typeof msg.unitId === 'string' &&
          Number.isFinite(msg.troops) &&
          msg.troops >= 0 &&
          msg.troops <= 20000 &&
          (!msg.owner || VALID_FACTIONS.has(String(msg.owner)));
        if (!ok) {
          sendError('行軍訊息欄位不合法');
          return;
        }
      }
      if (msg.type === 'battle_result') {
        const ok =
          typeof msg.targetNodeId === 'string' &&
          ['attacker', 'defender', 'draw'].includes(msg.winner);
        if (!ok) {
          sendError('戰鬥結果訊息欄位不合法');
          return;
        }
      }
      // 轉發給同房間的其他人，不回送給發送者自己。
      broadcast(currentRoom, { ...msg, senderFaction: currentFaction }, ws);
    } else {
      sendError('請先加入房間再傳送訊息');
    }
  });

  ws.on('close', () => {
    // 斷線清理：從房間移除，房間空了就刪除房間記錄。
    leaveRoom();
  });
});

function broadcast(roomCode, payload, exceptWs = null) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const data = JSON.stringify(payload);
  for (const client of room.members) {
    if (client === exceptWs) continue;
    if (client.readyState === 1) {
      try {
        client.send(data);
      } catch {
        // 單一客戶端傳送失敗不影響其他人
      }
    }
  }
}

console.log(`[三國戰棋] WebSocket 多人房間伺服器已啟動：ws://localhost:${PORT}`);
