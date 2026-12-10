import React, { useState } from 'react';
import {
  BrVictoryRule,
  FactionId,
  GameMode,
  QuickMapPreset,
  QuickVictoryRule,
  RoomConfig,
} from '../types/game';

interface LobbyProps {
  onStartGame: (config: RoomConfig) => void;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export const Lobby: React.FC<LobbyProps> = ({ onStartGame }) => {
  const [mode, setMode] = useState<GameMode>('quick');
  const [roomCode, setRoomCode] = useState<string>(generateRoomCode());
  const [playerFaction, setPlayerFaction] = useState<Exclude<FactionId, 'neutral'>>('shu');
  const [mapPreset, setMapPreset] = useState<QuickMapPreset>('standard_3k');
  const [quickPlayersMode, setQuickPlayersMode] = useState<'1v2' | '2v1' | '3p'>('1v2');
  const [fairLevel10, setFairLevel10] = useState<boolean>(false);
  const [quickVictory, setQuickVictory] = useState<QuickVictoryRule>('unify');

  // Battle Royale
  const [maxPlayers, setMaxPlayers] = useState<number>(8);
  const [fillWithAi, setFillWithAi] = useState<boolean>(true);
  const [brVictory, setBrVictory] = useState<BrVictoryRule>('hold_capital_5m');
  const [newbieProtection, setNewbieProtection] = useState<boolean>(true);
  const [bountyEnabled, setBountyEnabled] = useState<boolean>(true);
  const [wsUrl, setWsUrl] = useState<string>('');

  const handleLaunch = () => {
    onStartGame({
      roomCode: roomCode.trim().toUpperCase() || generateRoomCode(),
      mode,
      maxPlayers,
      fillWithAi,
      playerFaction,
      quickPlayersMode,
      fairLevel10,
      mapPreset: mode === 'battle_royale' ? 'full_13_provinces' : mapPreset,
      quickVictory,
      brVictory,
      newbieProtection,
      bountyEnabled,
      wsUrl: wsUrl.trim() || undefined,
    });
  };

  return (
    <div className="lobby-container">
      <div className="lobby-card">
        <div className="lobby-header">
          <h1>三國戰棋｜純策略沙盤對戰</h1>
          <p className="subtitle">
            零劇情・據點連線大地圖・正方形棋盤格戰術戰鬥（8×8 野戰／10×10 攻城戰）
          </p>
        </div>

        <div className="mode-tabs">
          <button
            className={`mode-tab ${mode === 'quick' ? 'active' : ''}`}
            onClick={() => setMode('quick')}
          >
            <strong>快速遊戲模式</strong>
            <span>三足鼎立・回合制（3 政令點／全域兵力池）</span>
          </button>
          <button
            className={`mode-tab ${mode === 'battle_royale' ? 'active' : ''}`}
            onClick={() => {
              setMode('battle_royale');
              setMapPreset('full_13_provinces');
            }}
          >
            <strong>大亂鬥模式</strong>
            <span>即時無等待・房間代碼・自動防禦預案・聚賢閣／點將台</span>
          </button>
        </div>

        <div className="lobby-grid">
          <div className="form-group">
            <label>選擇勢力</label>
            <div className="faction-row">
              {(['wei', 'shu', 'wu', 'qun'] as const).map((f) => (
                <button
                  key={f}
                  className={`faction-btn f-${f} ${playerFaction === f ? 'selected' : ''}`}
                  onClick={() => setPlayerFaction(f)}
                >
                  {f === 'wei' ? '魏（曹洪/樂進/李典）' : f === 'shu' ? '蜀（周倉/麋竺/簡雍）' : f === 'wu' ? '吳（韓當/程普/朱桓）' : '群（高順/張任/紀靈）'}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label>房間代碼（6 碼，可自訂或分享給好友）</label>
            <div className="row-inline">
              <input
                value={roomCode}
                maxLength={6}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                className="input-code"
              />
              <button className="btn-secondary" onClick={() => setRoomCode(generateRoomCode())}>
                重新產生
              </button>
            </div>
          </div>

          {mode === 'quick' ? (
            <>
              <div className="form-group">
                <label>對戰人數</label>
                <select
                  value={quickPlayersMode}
                  onChange={(e) => setQuickPlayersMode(e.target.value as '1v2' | '2v1' | '3p')}
                >
                  <option value="1v2">1 玩家 vs 2 AI</option>
                  <option value="2v1">2 玩家 vs 1 AI（連線）</option>
                  <option value="3p">3 玩家連線對戰</option>
                </select>
              </div>

              <div className="form-group">
                <label>戰略版圖</label>
                <select
                  value={mapPreset}
                  onChange={(e) => setMapPreset(e.target.value as QuickMapPreset)}
                >
                  <option value="standard_3k">標準三足鼎立圖（19 據點）</option>
                  <option value="river_naval">江河水戰圖（多水域與渡口）</option>
                  <option value="mountain_pass">山地關隘圖（五大關隘）</option>
                  <option value="full_13_provinces">十三州完整大地圖（25 據點）</option>
                </select>
              </div>

              <div className="form-group">
                <label>勝利條件</label>
                <select
                  value={quickVictory}
                  onChange={(e) => setQuickVictory(e.target.value as QuickVictoryRule)}
                >
                  <option value="unify">霸業統一（佔領全圖或消滅敵對勢力）</option>
                  <option value="capture_capital_12">12 回合內奪下洛陽／長安</option>
                  <option value="hold_8_turns">堅守主城 8 回合</option>
                  <option value="kill_30000">累計殲滅敵軍 30,000 兵</option>
                </select>
              </div>

              <div className="form-group checkbox-row">
                <label>
                  <input
                    type="checkbox"
                    checked={fairLevel10}
                    onChange={(e) => setFairLevel10(e.target.checked)}
                  />
                  公平競技（全員鎖定 Lv.10，解鎖偏將軍與中階計謀）
                </label>
              </div>
            </>
          ) : (
            <>
              <div className="form-group">
                <label>房間人數上限（4～16 人）</label>
                <input
                  type="number"
                  min={4}
                  max={16}
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(Math.max(4, Math.min(16, Number(e.target.value))))}
                />
              </div>

              <div className="form-group">
                <label>勝利條件</label>
                <select
                  value={brVictory}
                  onChange={(e) => setBrVictory(e.target.value as BrVictoryRule)}
                >
                  <option value="hold_capital_5m">佔領洛陽／長安並連續守住 5 分鐘</option>
                  <option value="score_30m">對局 30 分鐘依總積分結算第一</option>
                  <option value="last_survivor">最後存活者獲勝</option>
                </select>
              </div>

              <div className="form-group checkbox-row">
                <label>
                  <input
                    type="checkbox"
                    checked={fillWithAi}
                    onChange={(e) => setFillWithAi(e.target.checked)}
                  />
                  以 AI 補滿剩餘席位
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={newbieProtection}
                    onChange={(e) => setNewbieProtection(e.target.checked)}
                  />
                  前 3 分鐘免戰保護期（僅可打中立空城與佈防）
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={bountyEnabled}
                    onChange={(e) => setBountyEnabled(e.target.checked)}
                  />
                  討伐懸賞（擊敗領土第一名軍資 +50%）
                </label>
              </div>
            </>
          )}

          <div className="form-group">
            <label>多人連線伺服器（選填，留空則直接單機／AI 房間開玩）</label>
            <input
              placeholder="例如 ws://localhost:8787"
              value={wsUrl}
              onChange={(e) => setWsUrl(e.target.value)}
            />
          </div>
        </div>

        <button className="btn-primary btn-launch" onClick={handleLaunch}>
          進入戰局（房間 {roomCode}）
        </button>
      </div>
    </div>
  );
};
