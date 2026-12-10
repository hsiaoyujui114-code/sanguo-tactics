import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8787);
const wss = new WebSocketServer({ port: PORT });

/** @type {Map<string, Set<import('ws').WebSocket>>} */
const rooms = new Map();

wss.on('connection', (ws) => {
  let currentRoom = null;
  let currentFaction = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'join' && msg.roomCode) {
        currentRoom = String(msg.roomCode).toUpperCase();
        currentFaction = msg.faction || 'wei';
        if (!rooms.has(currentRoom)) rooms.set(currentRoom, new Set());
        rooms.get(currentRoom).add(ws);

        broadcast(currentRoom, {
          type: 'system',
          roomCode: currentRoom,
          players: rooms.get(currentRoom).size,
          message: `玩家（${currentFaction}）加入房間 ${currentRoom}（目前 ${rooms.get(currentRoom).size} 人在線）`,
        });
      } else if (currentRoom) {
        broadcast(currentRoom, { ...msg, senderFaction: currentFaction });
      }
    } catch {
      // ignore malformed JSON
    }
  });

  ws.on('close', () => {
    if (currentRoom && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
      if (rooms.get(currentRoom).size === 0) {
        rooms.delete(currentRoom);
      } else {
        broadcast(currentRoom, {
          type: 'system',
          roomCode: currentRoom,
          players: rooms.get(currentRoom).size,
          message: `玩家（${currentFaction}）離開房間（剩餘 ${rooms.get(currentRoom).size} 人在線）`,
        });
      }
    }
  });
});

function broadcast(roomCode, payload) {
  const clients = rooms.get(roomCode);
  if (!clients) return;
  const data = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === 1) client.send(data);
  }
}

console.log(`[三國戰棋] WebSocket 多人房間伺服器已啟動：ws://localhost:${PORT}`);
