// 三國戰棋排行榜＋記錄 API（Cloudflare Worker + D1）
// 部署：Worker 名 sanguo-tactics-leaderboard，D1 binding 名 DB。
// 玩家身分：瀏覽器產生的匿名編號（localStorage 固定），同編號只算一位玩家。
// 防亂填：分數／回合／城池數範圍檢查，快速遊玩上限 2000，一般模式上限 100000，
// 每位玩家每種模式只留最高分。沒有帳號密碼，編號被別人知道就能冒用，這是已知限制。

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

function cleanText(v, max) {
  return String(v ?? '').trim().slice(0, max);
}

function cleanInt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : NaN;
}

const MODES = new Set(['quick1v1', 'quick2v2', 'campaign', 'general']);

function validateScore(body) {
  const playerId = cleanText(body.playerId, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(playerId)) return { error: '玩家編號不合法' };
  const mode = cleanText(body.mode || 'general', 24);
  if (!MODES.has(mode)) return { error: '模式不合法' };
  const score = cleanInt(body.score);
  const turns = cleanInt(body.turns ?? 0);
  const cities = cleanInt(body.cities ?? 0);
  if (!Number.isFinite(score) || score < 0) return { error: '分數不合法' };
  if (mode.startsWith('quick') && score > 2000) return { error: '快速遊玩分數上限 2000' };
  if (!mode.startsWith('quick') && score > 100000) return { error: '分數超出合理範圍' };
  if (!Number.isFinite(turns) || turns < 0 || turns > 1000) return { error: '回合數不合法' };
  if (!Number.isFinite(cities) || cities < 0 || cities > 100) return { error: '城池數不合法' };
  return {
    playerId,
    mode,
    score,
    turns,
    cities,
    name: cleanText(body.name, 24) || '無名玩家',
    faction: cleanText(body.faction, 24) || 'neutral',
  };
}

async function ensurePlayer(db, playerId, name) {
  const now = new Date().toISOString();
  const existing = await db.prepare('SELECT player_id FROM players WHERE player_id = ?').bind(playerId).first();
  if (existing) {
    await db.prepare('UPDATE players SET last_seen = ?, name = ? WHERE player_id = ?')
      .bind(now, name || '無名玩家', playerId).run();
    return false;
  }
  await db.prepare('INSERT INTO players (player_id, name, first_seen, last_seen) VALUES (?, ?, ?, ?)')
    .bind(playerId, name || '無名玩家', now, now).run();
  return true;
}

async function playerCount(db) {
  const row = await db.prepare('SELECT COUNT(*) AS c FROM players').first();
  return row ? row.c : 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const db = env.DB;

    try {
      if (request.method === 'GET' && (path === '/' || path === '/api/health')) {
        return json({ ok: true, service: 'sanguo-tactics-leaderboard', playerCount: await playerCount(db) });
      }

      if (request.method === 'GET' && path === '/api/players/count') {
        return json({ ok: true, playerCount: await playerCount(db) });
      }

      if (request.method === 'POST' && path === '/api/players') {
        const body = await request.json().catch(() => ({}));
        const playerId = cleanText(body.playerId, 64);
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(playerId)) return json({ ok: false, error: '玩家編號不合法' }, 400);
        const isNew = await ensurePlayer(db, playerId, cleanText(body.name, 24));
        return json({ ok: true, isNew, playerCount: await playerCount(db) });
      }

      if (request.method === 'POST' && path === '/api/scores') {
        const body = await request.json().catch(() => ({}));
        const v = validateScore(body);
        if (v.error) return json({ ok: false, error: v.error }, 400);
        await ensurePlayer(db, v.playerId, v.name);
        const now = new Date().toISOString();
        const prev = await db.prepare('SELECT score FROM scores WHERE player_id = ? AND mode = ?')
          .bind(v.playerId, v.mode).first();
        let updated = false;
        if (!prev || v.score > prev.score) {
          await db.prepare(
            `INSERT INTO scores (player_id, mode, name, faction, score, cities, turns, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(player_id, mode) DO UPDATE SET name=excluded.name, faction=excluded.faction,
               score=excluded.score, cities=excluded.cities, turns=excluded.turns, updated_at=excluded.updated_at`,
          ).bind(v.playerId, v.mode, v.name, v.faction, v.score, v.cities, v.turns, now).run();
          updated = true;
        }
        const best = Math.max(v.score, prev ? prev.score : 0);
        const rankRow = await db.prepare('SELECT COUNT(*) AS c FROM scores WHERE mode = ? AND score > ?')
          .bind(v.mode, best).first();
        return json({
          ok: true, updated, bestScore: best, rank: (rankRow ? rankRow.c : 0) + 1,
          playerCount: await playerCount(db),
        });
      }

      if (request.method === 'GET' && path === '/api/scores') {
        const mode = cleanText(url.searchParams.get('mode') || '', 24);
        const limit = Math.min(50, Math.max(1, cleanInt(url.searchParams.get('limit') || 20) || 20));
        let rows;
        if (mode && MODES.has(mode)) {
          rows = await db.prepare(
            'SELECT name, faction, score, cities, turns, mode, updated_at AS date FROM scores WHERE mode = ? ORDER BY score DESC, updated_at ASC LIMIT ?',
          ).bind(mode, limit).all();
        } else {
          rows = await db.prepare(
            'SELECT name, faction, score, cities, turns, mode, updated_at AS date FROM scores ORDER BY score DESC, updated_at ASC LIMIT ?',
          ).bind(limit).all();
        }
        return json({ ok: true, entries: rows.results || [], playerCount: await playerCount(db) });
      }

      // 記錄功能：每場對局一筆（勝敗／分數／回合／模式），可讀回自己的最近對局與總戰績。
      if (request.method === 'POST' && path === '/api/records') {
        const body = await request.json().catch(() => ({}));
        const v = validateScore({ ...body, mode: body.mode || 'general' });
        if (v.error) return json({ ok: false, error: v.error }, 400);
        const result = cleanText(body.result, 8);
        if (!['win', 'lose', 'draw'].includes(result)) return json({ ok: false, error: '勝敗結果不合法' }, 400);
        await ensurePlayer(db, v.playerId, v.name);
        const detail = cleanText(body.detail, 500);
        await db.prepare(
          'INSERT INTO records (player_id, mode, result, score, turns, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).bind(v.playerId, v.mode, result, v.score, v.turns, detail, new Date().toISOString()).run();
        return json({ ok: true });
      }

      if (request.method === 'GET' && path === '/api/records') {
        const playerId = cleanText(url.searchParams.get('playerId') || '', 64);
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(playerId)) return json({ ok: false, error: '玩家編號不合法' }, 400);
        const limit = Math.min(50, Math.max(1, cleanInt(url.searchParams.get('limit') || 20) || 20));
        const rows = await db.prepare(
          'SELECT mode, result, score, turns, detail, created_at AS date FROM records WHERE player_id = ? ORDER BY id DESC LIMIT ?',
        ).bind(playerId, limit).all();
        const agg = await db.prepare(
          `SELECT COUNT(*) AS games,
                  SUM(CASE WHEN result='win' THEN 1 ELSE 0 END) AS wins,
                  SUM(CASE WHEN result='lose' THEN 1 ELSE 0 END) AS losses,
                  SUM(CASE WHEN result='draw' THEN 1 ELSE 0 END) AS draws,
                  MAX(score) AS bestScore
           FROM records WHERE player_id = ?`,
        ).bind(playerId).first();
        return json({
          ok: true,
          records: rows.results || [],
          summary: {
            games: agg?.games ?? 0, wins: agg?.wins ?? 0, losses: agg?.losses ?? 0,
            draws: agg?.draws ?? 0, bestScore: agg?.bestScore ?? 0,
          },
        });
      }

      return json({ ok: false, error: '找不到這個路徑' }, 404);
    } catch (err) {
      return json({ ok: false, error: String(err && err.message ? err.message : err) }, 500);
    }
  },
};
