// 第四輪：戰績統計＋戰報／回放介面。
// 生涯戰績（勝／敗／殲敵／攻城／單挑／最高分）＋最近 30 場戰報清單，
// 戰報可匯出 JSON 下載分享；點一場戰報可以看到該仗的文字戰況回放。
import React, { useState } from 'react';
import { FACTION_META } from '../data/maps';
import { formatTroops } from '../utils/format';
import { exportReportsJson, type BattleReport, type CareerStats } from '../utils/stats';
import { ReplayViewer } from './ReplayViewer';
import type { ReplayStep } from '../utils/round7';

interface Props {
  stats: CareerStats;
  reports: BattleReport[];
  onClear: () => void;
  onClose: () => void;
}

export const StatsModal: React.FC<Props> = ({ stats, reports, onClear, onClose }) => {
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [replay, setReplay] = useState<ReplayStep[] | null>(null);
  const winRate = stats.gamesPlayed > 0 ? Math.round((stats.wins / stats.gamesPlayed) * 100) : 0;
  const download = () => {
    try {
      const blob = new Blob([exportReportsJson()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sanguo-battle-reports-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // 忽略
    }
  };
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>🏆 戰績統計／戰報</h3>
          <button className="btn-mini" onClick={onClose}>
            關閉
          </button>
        </div>
        <div className="sub-box">
          <div className="stat-pills">
            <span>對局 {stats.gamesPlayed} 場</span>
            <span>戰鬥 {stats.battlesPlayed ?? 0} 場（勝 {stats.battleWins ?? 0}／敗 {stats.battleLosses ?? 0}）</span>
            <span>勝 {stats.wins}／敗 {stats.losses}</span>
            <span>勝率 {winRate}%</span>
            <span>累計殲敵 {formatTroops(stats.totalKills)}</span>
            <span>攻城 {stats.totalSiegesWon}</span>
            <span>單挑勝 {stats.totalDuelsWon}</span>
            <span>最高分 {stats.bestScore.toLocaleString()}</span>
          </div>
          <div className="hint-text">
            戰績存在這台裝置的瀏覽器裡；戰報是每場戰鬥的結算記錄，匯出 JSON 可以分享給別人看。
          </div>
        </div>
        <div className="btn-wrap" style={{ marginTop: 10, marginBottom: 10 }}>
          <button className="btn-secondary btn-sm" onClick={download} disabled={reports.length === 0}>
            ⬇ 匯出戰報 JSON（{reports.length} 場）
          </button>
          <button
            className="btn-mini"
            onClick={() => {
              if (window.confirm('確定要清空全部戰績與戰報嗎？')) onClear();
            }}
          >
            清空戰績
          </button>
        </div>
        <div className="unit-list">
          {reports.length === 0 && <div className="hint-text">還沒有戰報，打一仗就會記在這裡。</div>}
          {reports.map((r) => {
            const open = openReportId === r.id;
            return (
              <div key={r.id} className="unit-row" style={{ display: 'block' }}>
                <div
                  style={{ cursor: 'pointer' }}
                  onClick={() => setOpenReportId(open ? null : r.id)}
                >
                  <strong>
                    {r.winner === 'draw'
                      ? '平手'
                      : r.winner === 'attacker'
                      ? `${FACTION_META[r.attackerFaction]?.name} 攻克`
                      : `${FACTION_META[r.defenderFaction]?.name} 守住`}
                    {` ${r.nodeName}`}
                  </strong>
                  <div className="unit-stats">
                    {new Date(r.at).toLocaleString('zh-TW')}｜{r.mode === 'battle_royale' ? '大亂鬥' : '快速遊戲'}｜
                    攻損 {formatTroops(r.attackerLosses)}／守損 {formatTroops(r.defenderLosses)}
                    {r.capturedGeneralIds.length > 0 ? `｜俘虜 ${r.capturedGeneralIds.length} 將` : ''}
                    {r.goldLooted > 0 ? `｜掠奪 ${r.goldLooted} 金` : ''}｜{open ? '▲ 收起' : '▼ 看戰況'}
                  </div>
                </div>
                {open && (
                  <div className="sub-box" style={{ marginTop: 8 }}>
                    {Array.isArray(r.replaySteps) && r.replaySteps.length > 0 && (
                      <button className="btn-primary btn-sm" onClick={() => setReplay(r.replaySteps as ReplayStep[])}>
                        ▶ 一步一步回放這場戰鬥（{r.replaySteps.length} 步）
                      </button>
                    )}
                    {r.logLines.length === 0 ? (
                      <div className="hint-text">這場沒有留下文字戰況。</div>
                    ) : (
                      r.logLines.slice(0, 20).map((line, i) => (
                        <div key={i} className="log-line">
                          {line}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {replay && <ReplayViewer steps={replay} onClose={() => setReplay(null)} />}
    </div>
  );
};
