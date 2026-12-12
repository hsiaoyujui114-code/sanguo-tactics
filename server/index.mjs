import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8787);
// 預設每房間最多 6 人；join 訊息帶 maxPlayers 時以該值為準（夾在 2–12 之間）。
const DEFAULT_MAX_PLAYERS = 6;
const MIN_MAX_PLAYERS = 2;
const MAX_MAX_PLAYERS = 12;
// 單則訊息上限 64KB，超過直接斷開。
const MAX_MESSAGE_BYTES = 64 * 1024;
// 心跳：每 30 秒 ping 一次，60 秒內沒回 pong 就斷開。
const HEARTBEAT_INTERVAL_MS = 30 * 1000;

// 客戶端送來的 faction 只接受這幾種，其餘一律視為 neutral。
const VALID_FACTIONS = new Set(['wei', 'shu', 'wu', 'qun', 'nanman', 'neutral']);

const wss = new WebSocketServer({ port: PORT });

/** @type {Map<string, { members: Set<import('ws').WebSocket>, maxPlayers: number }>} */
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
    // 超大訊息直接斷開，不解析、不回覆。
    const byteLength = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(String(raw));
    if (byteLength > MAX_MESSAGE_BYTES) {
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
        room = { members: new Set(), maxPlayers };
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
    } else if (currentRoom) {
      // 第四輪：只轉發白名單內的同步訊息，其他一律擋掉並回 error。
      // march（行軍）與 battle_result（戰鬥結果）要先驗欄位：缺欄位、兵數離譜、
      // 勢力不在白名單就不轉發，避免有人用假訊息改別人的戰局。
      const ALLOWED_TYPES = new Set(['chat', 'system', 'march', 'battle_result', 'presence', 'ping']);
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
