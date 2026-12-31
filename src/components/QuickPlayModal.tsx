import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EQUIPMENT_LIST } from '../data/equipment';
import { createInitialGenerals, getFactionSeeds } from '../data/generals';
import { BATTLE_ITEMS } from '../data/round16';
import { UNIT_DEFINITIONS } from '../data/units';
import {
  createQuickPlayBattle, defaultQuickLoadout, generalsPerPlayer, QUICK_BATTLE_KINDS,
  sanitizeQuickPlayConfig,
} from '../utils/round18';
import {
  cancelQuickMatch, createOnlineRoom, heartbeatRoom, joinOnlineRoom,
  leaveOnlineRoom, onlineStatusText, quickMatch,
  startOnlineRoomBattle, subscribeMatchQueue, subscribeOnlineRoom, type OnlineRoom,
} from '../utils/firebaseOnline';
import { isCloudConfigured } from '../utils/cloudSave';
import { leaderboardModeLabel, listCloudScores, listLocalScores, type LeaderboardEntry } from '../utils/leaderboard';
import { cfListRecords, cfPlayerCount, cfRegisterPlayer } from '../utils/cloudflareLeaderboard';
import type { FactionId, QuickBattleKind, QuickLoadoutSlot, QuickPlayConfig, RoomConfig } from '../types/game';

const FACTIONS: { id: Exclude<FactionId, 'neutral'>; name: string }[] = [
  { id: 'shu', name: '蜀漢' }, { id: 'wei', name: '曹魏' }, { id: 'wu', name: '東吳' },
  { id: 'qun', name: '群雄' }, { id: 'nanman', name: '南蠻' },
];

interface Props {
  onClose: () => void;
  onStartGame: (config: RoomConfig) => void;
}

export const QuickPlayModal: React.FC<Props> = ({ onClose, onStartGame }) => {
  const [teamSize, setTeamSize] = useState<1 | 2>(1);
  const [battleKind, setBattleKind] = useState<QuickBattleKind>('field');
  const [mapSize, setMapSize] = useState<'small' | 'standard'>('small');
  const [maxTurns, setMaxTurns] = useState(8);
  const [playerFaction, setPlayerFaction] = useState<Exclude<FactionId, 'neutral'>>('shu');
  const [enemyFaction, setEnemyFaction] = useState<Exclude<FactionId, 'neutral'>>('wei');
  const [playerName, setPlayerName] = useState('');
  const [items, setItems] = useState<Record<string, number>>({ herb: 2, wine: 1, clear: 1 });
  const [loadout, setLoadout] = useState<QuickLoadoutSlot[]>(() =>
    defaultQuickLoadout(getFactionSeeds('shu').slice(0, 3).map((g) => g.id), 'field'));
  const [notice, setNotice] = useState(onlineStatusText());
  const [busy, setBusy] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [room, setRoom] = useState<OnlineRoom | null>(null);
  const [myUid, setMyUid] = useState('');
  const [waitingMatch, setWaitingMatch] = useState(false);
  const [playerCount, setPlayerCount] = useState<number | null>(null);
  const [cloudScores, setCloudScores] = useState<LeaderboardEntry[] | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const startedRef = useRef(false);
  const cfgRef = useRef<QuickPlayConfig | null>(null);

  const perPlayer = generalsPerPlayer(teamSize);
  const factionGenerals = useMemo(() => getFactionSeeds(playerFaction), [playerFaction]);
  const unitOptions = useMemo(
    () => UNIT_DEFINITIONS.filter((u) => battleKind === 'naval' ? u.category === 'navy' || u.category === 'archer' : u.category !== 'navy'),
    [battleKind],
  );

  const resetLoadout = (faction: Exclude<FactionId, 'neutral'>, kind: QuickBattleKind, size: 1 | 2) => {
    const ids = [...getFactionSeeds(faction)]
      .sort((a, b) => (b.stats.wu + b.stats.tong + b.stats.zhi) - (a.stats.wu + a.stats.tong + a.stats.zhi))
      .slice(0, generalsPerPlayer(size)).map((g) => g.id);
    setLoadout(defaultQuickLoadout(ids, kind));
  };

  const buildCfg = (opponent: 'ai' | 'online'): QuickPlayConfig => sanitizeQuickPlayConfig({
    teamSize, battleKind, mapSize, maxTurns, playerFaction, enemyFaction,
    loadout: loadout.slice(0, perPlayer), items, opponent,
    playerName: playerName.trim() || '玩家',
  });

  const launch = (cfg: QuickPlayConfig) => {
    if (startedRef.current) return;
    startedRef.current = true;
    unsubRef.current?.();
    onStartGame({
      roomCode: cfg.roomCode || 'QUICK',
      mode: 'quick', maxPlayers: cfg.teamSize * 2, fillWithAi: true,
      playerFaction: cfg.playerFaction,
      selectedGeneralIds: cfg.loadout.map((s) => s.generalId),
      mapPreset: 'standard_3k', quickVictory: 'unify', difficulty: 'normal',
      scenarioId: null, storyMode: false, twoPlayerLocal: false, armyLevelMode: 'original',
      quickPlay: cfg,
    });
  };

  // 房間變化：人齊房主自動開打；客人收到戰場就進場；對手離開提示。
  useEffect(() => {
    if (!room || !myUid || startedRef.current) return;
    const players = Object.values(room.players);
    const left = players.filter((p) => p.uid !== myUid && p.status === 'left');
    if (left.length > 0 && room.status === 'waiting') {
      setNotice(`${left.map((p) => p.name).join('、')} 離開了房間。可以等別人加入，或按 AI 補位先開打。`);
    }
    const me = room.players[myUid];
    if (room.status === 'playing' && room.battle && me) {
      const base = cfgRef.current ?? buildCfg('online');
      launch({
        ...base, opponent: 'online', roomCode: room.code, onlineUid: myUid,
        onlineSide: me.side, initialBattle: room.battle,
        opponentName: players.find((p) => p.uid !== myUid)?.name,
        onlinePlayers: players.map((p) => ({
          uid: p.uid, name: p.name, side: p.side, slot: p.slot,
          faction: p.faction, loadout: p.loadout, items: p.items,
        })),
      });
      return;
    }
    if (room.hostUid === myUid && room.status === 'waiting' && room.playerUids.length >= room.teamSize * 2) {
      void hostStart(room, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, myUid]);

  useEffect(() => () => { unsubRef.current?.(); }, []);

  const watchRoom = async (code: string) => {
    unsubRef.current?.();
    const sub = await subscribeOnlineRoom(code, (r) => setRoom(r), (reason) => setNotice(reason));
    if (sub.ok && sub.unsubscribe) unsubRef.current = sub.unsubscribe;
    else setNotice(sub.reason);
  };

  const hostStart = async (targetRoom: OnlineRoom, aiFill: boolean) => {
    if (busy || startedRef.current) return;
    setBusy(true);
    try {
      const base = cfgRef.current ?? buildCfg('online');
      const players = Object.values(targetRoom.players);
      const cfg: QuickPlayConfig = {
        ...base, opponent: 'online', roomCode: targetRoom.code, onlineUid: myUid || targetRoom.hostUid,
        onlineSide: 'attacker',
        onlinePlayers: players.map((p) => ({
          uid: p.uid, name: p.name, side: p.side, slot: p.slot,
          faction: p.faction, loadout: p.loadout, items: p.items,
        })),
      };
      const generals = createInitialGenerals(cfg.playerFaction, false, cfg.loadout.map((s) => s.generalId));
      const battle = createQuickPlayBattle(cfg, generals);
      const res = await startOnlineRoomBattle(targetRoom.code, battle, aiFill);
      setNotice(res.reason);
      if (res.ok) launch({ ...cfg, initialBattle: battle });
    } finally {
      setBusy(false);
    }
  };

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  const updateSlot = (idx: number, patch: Partial<QuickLoadoutSlot>) =>
    setLoadout((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));

  const roomPlayers = room ? Object.values(room.players).sort((a, b) => a.slot - b.slot) : [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card wide quick-play-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>⚡ 快速對戰（1對1每邊3將／2對2每邊4將）</h3>
          <button className="btn-mini" onClick={onClose}>關閉</button>
        </div>
        <p className="hint-text">
          時間不多就打這個：選好戰場、武將、兵種、武器道具，一頁選完直接開打，{maxTurns} 回合內分勝負。
          連線是不同手機／電腦各下各的令，不是同機輪流。{isCloudConfigured() ? '' : '玩家計數、排行榜、對局記錄走 Cloudflare 已上線；連線對戰（Firebase）尚未設定時可先打 AI，連線按鈕會誠實告訴你還沒設定，不會假裝連上。'}
        </p>

        <div className="quick-play-grid">
          <label>模式
            <select aria-label="快速對戰模式" value={teamSize} onChange={(e) => { const v = Number(e.target.value) as 1 | 2; setTeamSize(v); resetLoadout(playerFaction, battleKind, v); }}>
              <option value={1}>1 對 1（每人 3 將）</option>
              <option value={2}>2 對 2（每人 2 將，隊友可真人或 AI 補位）</option>
            </select>
          </label>
          <label>戰場類型
            <select aria-label="戰場類型" value={battleKind} onChange={(e) => { const v = e.target.value as QuickBattleKind; setBattleKind(v); resetLoadout(playerFaction, v, teamSize); }}>
              {QUICK_BATTLE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}｜{k.desc}</option>)}
            </select>
          </label>
          <label>地圖大小
            <select aria-label="地圖大小" value={mapSize} onChange={(e) => setMapSize(e.target.value as 'small' | 'standard')}>
              <option value="small">小地圖 8×8（快）</option>
              <option value="standard">標準 10×10</option>
            </select>
          </label>
          <label>回合上限（短版）
            <select aria-label="回合上限" value={maxTurns} onChange={(e) => setMaxTurns(Number(e.target.value))}>
              {[4, 6, 8, 10, 12, 15].map((n) => <option key={n} value={n}>{n} 回合</option>)}
            </select>
          </label>
          <label>我的勢力
            <select aria-label="我的勢力" value={playerFaction} onChange={(e) => { const v = e.target.value as Exclude<FactionId, 'neutral'>; setPlayerFaction(v); if (v === enemyFaction) setEnemyFaction(v === 'wei' ? 'shu' : 'wei'); resetLoadout(v, battleKind, teamSize); }}>
              {FACTIONS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label>敵方勢力（打 AI 時）
            <select aria-label="敵方勢力" value={enemyFaction} onChange={(e) => setEnemyFaction(e.target.value as Exclude<FactionId, 'neutral'>)}>
              {FACTIONS.filter((f) => f.id !== playerFaction).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label>玩家名字
            <input aria-label="玩家名字" value={playerName} maxLength={16} placeholder="排行榜與房間顯示" onChange={(e) => setPlayerName(e.target.value)} />
          </label>
        </div>

        <div className="section-heading">我的配裝（武將／兵種／武器／坐騎／兵書）</div>
        {loadout.slice(0, perPlayer).map((slot, idx) => (
          <div className="quick-loadout-row" key={idx}>
            <select aria-label={`第${idx + 1}位武將`} value={slot.generalId} onChange={(e) => updateSlot(idx, { generalId: e.target.value })}>
              {factionGenerals.map((g) => <option key={g.id} value={g.id}>{g.name}（武{g.stats.wu} 統{g.stats.tong} 智{g.stats.zhi}）</option>)}
            </select>
            <select aria-label={`第${idx + 1}位兵種`} value={slot.unitId} onChange={(e) => updateSlot(idx, { unitId: e.target.value })}>
              {unitOptions.map((u) => <option key={u.id} value={u.id}>{u.name}（攻{u.atk} 防{u.def}）</option>)}
            </select>
            {(['weapon', 'horse', 'book'] as const).map((kind) => (
              <select
                key={kind}
                aria-label={`第${idx + 1}位${kind === 'weapon' ? '武器' : kind === 'horse' ? '坐騎' : '兵書'}`}
                value={(kind === 'weapon' ? slot.weaponId : kind === 'horse' ? slot.horseId : slot.bookId) ?? ''}
                onChange={(e) => updateSlot(idx, kind === 'weapon' ? { weaponId: e.target.value || undefined } : kind === 'horse' ? { horseId: e.target.value || undefined } : { bookId: e.target.value || undefined })}
              >
                <option value="">{kind === 'weapon' ? '武器：無' : kind === 'horse' ? '坐騎：無' : '兵書：無'}</option>
                {EQUIPMENT_LIST.filter((eq) => eq.slot === kind).map((eq) => (
                  <option key={eq.id} value={eq.id}>{eq.name}｜{eq.effectDesc}</option>
                ))}
              </select>
            ))}
          </div>
        ))}
        <div className="quick-play-grid">
          {BATTLE_ITEMS.map((item) => (
            <label key={item.id}>{item.icon} {item.name}（{item.desc}）
              <select aria-label={item.name} value={items[item.id] ?? 0} onChange={(e) => setItems((p) => ({ ...p, [item.id]: Number(e.target.value) }))}>
                {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n} 個</option>)}
              </select>
            </label>
          ))}
        </div>

        <div className="btn-wrap" style={{ marginTop: 12 }}>
          <button className="btn-primary" disabled={busy} onClick={() => launch(buildCfg('ai'))}>
            🤖 直接打 AI 開打（{teamSize}對{teamSize}{teamSize === 2 ? '，隊友 AI 補位' : ''}）
          </button>
          <button className="btn-warning" disabled={busy} onClick={() => void run(async () => {
            const cfg = buildCfg('online'); cfgRef.current = cfg;
            const res = await createOnlineRoom(cfg);
            setNotice(res.reason);
            if (res.ok && res.room && res.uid) { setMyUid(res.uid); setRoom(res.room); await watchRoom(res.room.code); }
          })}>🏠 建立房間（房間碼邀請）</button>
          <input aria-label="房間碼" value={joinCode} maxLength={6} placeholder="輸入 6 碼房間碼" onChange={(e) => setJoinCode(e.target.value.toUpperCase())} style={{ width: 140 }} />
          <button className="btn-warning" disabled={busy} onClick={() => void run(async () => {
            const cfg = buildCfg('online'); cfgRef.current = cfg;
            const res = await joinOnlineRoom(joinCode, cfg);
            setNotice(res.reason);
            if (res.ok && res.room && res.uid) { setMyUid(res.uid); setRoom(res.room); await watchRoom(res.room.code); }
          })}>🔑 加入房間</button>
          <button className="btn-warning" disabled={busy || waitingMatch} onClick={() => void run(async () => {
            const cfg = buildCfg('online'); cfgRef.current = cfg;
            const res = await quickMatch(cfg);
            setNotice(res.reason);
            if (res.ok && res.uid) {
              setMyUid(res.uid);
              if (res.room) { setRoom(res.room); await watchRoom(res.room.code); }
              else if (res.waiting) {
                setWaitingMatch(true);
                const sub = await subscribeMatchQueue(res.uid, (entry) => {
                  if (entry.status === 'matched' && entry.roomCode) {
                    setWaitingMatch(false);
                    setNotice(`配對成功！房間 ${entry.roomCode}，等房主開打。`);
                    void joinOnlineRoom(entry.roomCode, cfg).then(async (joined) => {
                      if (joined.ok && joined.room) { setRoom(joined.room); await watchRoom(joined.room.code); }
                    });
                  }
                }, (reason) => setNotice(reason));
                if (sub.unsubscribe) unsubRef.current = sub.unsubscribe;
              }
            }
          })}>🎯 快速配對</button>
          {waitingMatch && (
            <>
              <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
                const res = await cancelQuickMatch(); setWaitingMatch(false); setNotice(`${res.reason}改打 AI（AI 補位先開打）。`);
                launch(buildCfg('ai'));
              })}>AI 補位先開打</button>
              <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
                const res = await cancelQuickMatch(); setWaitingMatch(false); setNotice(res.reason);
              })}>取消配對</button>
            </>
          )}
        </div>

        {room && (
          <div className="sub-box" style={{ marginTop: 10 }}>
            <strong>房間 {room.code}</strong>｜{room.teamSize}對{room.teamSize}｜{room.playerUids.length}/{room.teamSize * 2} 人
            <ul>
              {roomPlayers.map((p) => (
                <li key={p.uid}>{p.side === 'attacker' ? '攻方' : '守方'}：{p.name}{p.uid === myUid ? '（你）' : ''}{p.status === 'left' ? '（已離開）' : ''}</li>
              ))}
            </ul>
            <div className="btn-wrap">
              {room.hostUid === myUid && room.status === 'waiting' && (
                <button className="btn-primary" disabled={busy} onClick={() => void hostStart(room, room.playerUids.length < room.teamSize * 2)}>
                  {room.playerUids.length >= room.teamSize * 2 ? '人齊了，開打' : 'AI 補位先開打'}
                </button>
              )}
              <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
                const res = await leaveOnlineRoom(room.code); setNotice(res.reason); setRoom(null); unsubRef.current?.();
              })}>離開房間</button>
            </div>
          </div>
        )}

        <div className="sub-box" style={{ marginTop: 10 }}>
          <strong>玩家計數與全玩家排行榜</strong>
          <p className="hint-text" role="status">{notice}</p>
          {playerCount !== null && <p>目前共有 {playerCount} 位玩家（同編號只算一次，Cloudflare）。</p>}
          <div className="btn-wrap">
            <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
              const res = await cfRegisterPlayer(playerName.trim() || undefined);
              setNotice(res.reason);
              if (res.ok && typeof res.playerCount === 'number') setPlayerCount(res.playerCount);
            })}>👤 登記並計數（Cloudflare）</button>
            <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
              const res = await cfPlayerCount(); setNotice(res.reason);
              if (res.ok && typeof res.playerCount === 'number') setPlayerCount(res.playerCount);
            })}>看玩家總數</button>
            <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
              const res = await cfListRecords(10);
              setNotice(res.ok && res.summary
                ? `雲端戰績：${res.summary.games} 場，${res.summary.wins} 勝 ${res.summary.losses} 敗 ${res.summary.draws} 平，最高 ${res.summary.bestScore} 分。最近：${(res.records || []).map((r: any) => `${r.mode} ${r.result === 'win' ? '勝' : r.result === 'lose' ? '敗' : '平'} ${r.score}分`).join('、') || '還沒有記錄'}`
                : res.reason);
            })}>📜 我的雲端記錄</button>
            <button className="btn-secondary" disabled={busy} onClick={() => void run(async () => {
              const res = await listCloudScores(20); setNotice(res.reason);
              setCloudScores(res.ok ? res.entries ?? [] : null);
            })}>🏆 全玩家排行榜</button>
          </div>
          {cloudScores && (cloudScores.length === 0
            ? <p className="hint-text">全玩家排行榜還沒有成績，打完快速對戰結算就會送分上榜。玩家總數包含已登記但還沒上榜的人，所以可能比榜單人數多。</p>
            : <ol>{cloudScores.map((e, i) => <li key={i}>{e.name}｜{leaderboardModeLabel(e.mode)}｜{e.score} 分｜{e.turns} 回合</li>)}</ol>)}
          {!cloudScores && listLocalScores(5).length > 0 && (
            <p className="hint-text">本機排行榜前五：{listLocalScores(5).map((e) => `${e.name} ${e.score}分`).join('、')}</p>
          )}
        </div>
        {room && myUid && <Heartbeat code={room.code} />}
      </div>
    </div>
  );
};

const Heartbeat: React.FC<{ code: string }> = ({ code }) => {
  useEffect(() => {
    void heartbeatRoom(code);
    const timer = window.setInterval(() => void heartbeatRoom(code), 15000);
    return () => window.clearInterval(timer);
  }, [code]);
  return null;
};
