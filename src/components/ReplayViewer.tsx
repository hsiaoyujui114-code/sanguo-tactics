// 第七輪：戰鬥回放播放器——一步一步重播每回合的單位位置與戰況。
// 10×10 格子（攻方紅、守方藍，顯示名字首字），可上一步／下一步／自動播放。
import React, { useEffect, useMemo, useState } from 'react';
import { GeneralAvatar } from './GeneralAvatar';
import type { FactionId } from '../types/game';

export interface ReplayViewerProps {
  steps: {
    index: number;
    turn: number;
    log: string;
    units: { id: string; generalId?: string; faction?: string; name: string; side: string; x: number; y: number; troops: number; morale: number }[];
    gateHp: number;
    wallHp: number;
    gridSize?: number;
    isSiege?: boolean;
    terrain?: string[][];
    maxGateHp?: number;
    maxWallHp?: number;
  }[];
  onClose: () => void;
}

const DEFAULT_GRID = 10;
const PLAY_MS = 900;

function isAttacker(side: string): boolean {
  return side === 'attacker' || side === 'attack' || side.includes('攻');
}

export function ReplayViewer(props: ReplayViewerProps) {
  const { steps, onClose } = props;
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);

  // steps 換了一批（或變短）時，把位置夾回有效範圍
  useEffect(() => {
    setPos((p) => Math.min(p, Math.max(0, steps.length - 1)));
  }, [steps.length]);

  useEffect(() => {
    if (!playing || steps.length === 0) return;
    const timer = window.setInterval(() => {
      setPos((p) => {
        if (p >= steps.length - 1) {
          setPlaying(false);
          return p;
        }
        return p + 1;
      });
    }, PLAY_MS);
    return () => window.clearInterval(timer);
  }, [playing, steps.length]);

  const step = steps.length > 0 ? steps[Math.min(pos, steps.length - 1)] : undefined;
  const grid = step?.gridSize ?? DEFAULT_GRID;
  const wallCol = grid - 4; // 與戰場一致：攻城戰城牆在右側第 grid-4 欄

  // 同一格可能站多個單位：全部疊著顯示（小圓點列），不互相遮掉
  const byCell = useMemo(() => {
    const map = new Map<string, NonNullable<typeof step>['units']>();
    if (step) {
      for (const u of step.units) {
        if (u.x < 0 || u.x >= grid || u.y < 0 || u.y >= grid) continue;
        const key = `${u.x},${u.y}`;
        const arr = map.get(key);
        if (arr) arr.push(u);
        else map.set(key, [u]);
      }
    }
    return map;
  }, [step, grid]);

  const togglePlay = () => {
    if (!playing && pos >= steps.length - 1) setPos(0); // 播完了再按播放＝從頭播
    setPlaying((v) => !v);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card wide replay-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>🎬 戰鬥回放</h3>
          <button className="btn-mini touch-target" onClick={onClose}>
            關閉
          </button>
        </div>

        {!step ? (
          <div className="hint-text replay-empty">無回放資料，打一仗之後就能在這裡一步一步重看。</div>
        ) : (
          <>
            <div className="row-between replay-meta">
              <span>
                第 {pos + 1}／{steps.length} 步（回合 {step.turn}）
              </span>
              <span className="hint-text">
                <span className="replay-legend attacker" /> 攻方
                {'　'}
                <span className="replay-legend defender" /> 守方
              </span>
            </div>
            <div className="round7-progress replay-progress" role="progressbar" aria-valuenow={pos + 1} aria-valuemin={1} aria-valuemax={steps.length}>
              <div
                className="round7-progress-fill"
                style={{ width: `${steps.length > 0 ? ((pos + 1) / steps.length) * 100 : 0}%` }}
              />
            </div>

            <div className="replay-layout">
              <div className="replay-grid" style={{ gridTemplateColumns: `repeat(${grid}, 1fr)` }} aria-label={`回放棋盤，第 ${step.turn} 回合`}>
                {Array.from({ length: grid * grid }, (_, i) => {
                  const x = i % grid;
                  const y = Math.floor(i / grid);
                  const units = byCell.get(`${x},${y}`) ?? [];
                  const terrain = step.terrain?.[y]?.[x];
                  const isWall = terrain === 'wall' || (step.isSiege && x === wallCol);
                  const wallBroken = isWall && step.gateHp <= 0 && step.wallHp <= 0;
                  const wallDamaged = isWall && !wallBroken && (step.gateHp < (step.maxGateHp ?? step.gateHp) || step.wallHp < (step.maxWallHp ?? step.wallHp));
                  return (
                    <div
                      key={i}
                      className={`replay-cell${terrain ? ` terrain-${terrain}` : ''}${isWall ? ' replay-wall' : ''}${wallDamaged ? ' replay-wall-damaged' : ''}${wallBroken ? ' replay-wall-breached' : ''}`}
                      title={isWall ? `城牆｜城門 ${step.gateHp}｜城牆 ${step.wallHp}` : terrain}
                    >
                      {isWall && units.length === 0 && (
                        <span className="replay-wall-mark" aria-label={wallBroken ? '城牆已破' : wallDamaged ? '城牆受損' : '城牆'}>
                          {wallBroken ? '破' : '牆'}
                        </span>
                      )}
                      {units.map((u) => (
                        <span
                          key={u.id}
                          className={isAttacker(u.side) ? 'replay-unit attacker' : 'replay-unit defender'}
                          title={`${u.name}｜兵力 ${u.troops}｜士氣 ${u.morale}`}
                        >
                          {/* 第九輪：回放也要有頭像，不再只是名字首字色塊 */}
                          <GeneralAvatar
                            generalId={u.generalId ?? u.id}
                            name={u.name}
                            faction={(u.faction as FactionId) || 'qun'}
                            size={22}
                          />
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>

              <div className="replay-side">
                <div className="sub-box">
                  <div className="sub-title">這一步發生了什麼</div>
                  <div className="log-line replay-log">{step.log || '（這一步沒有戰況文字）'}</div>
                  <div className="stat-pills">
                    <span>🚪 城門血量 {step.gateHp}</span>
                    <span>🧱 城牆血量 {step.wallHp}</span>
                  </div>
                </div>
                <div className="sub-box">
                  <div className="sub-title">場上單位（{step.units.length}）</div>
                  <div className="unit-list replay-unit-list">
                    {step.units.length === 0 && <div className="hint-text">這一步場上沒有單位。</div>}
                    {step.units.map((u) => (
                      <div key={u.id} className="unit-row">
                        <strong>
                          <span className={isAttacker(u.side) ? 'replay-legend attacker' : 'replay-legend defender'} />{' '}
                          <GeneralAvatar generalId={u.generalId ?? u.id} name={u.name} faction={(u.faction as FactionId) || 'qun'} size={24} />{' '}
                          {u.name}
                        </strong>
                        <span className="unit-stats">
                          ({u.x}, {u.y})｜兵力 {u.troops}｜士氣 {u.morale}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="btn-wrap replay-controls">
              <button
                className="btn-secondary btn-sm touch-target"
                disabled={pos <= 0}
                onClick={() => {
                  setPlaying(false);
                  setPos((p) => Math.max(0, p - 1));
                }}
              >
                ⏮ 上一步
              </button>
              <button className="btn-primary btn-sm touch-target" onClick={togglePlay}>
                {playing ? '⏸ 暫停' : '▶ 播放'}
              </button>
              <button
                className="btn-secondary btn-sm touch-target"
                disabled={pos >= steps.length - 1}
                onClick={() => {
                  setPlaying(false);
                  setPos((p) => Math.min(steps.length - 1, p + 1));
                }}
              >
                下一步 ⏭
              </button>
              <input
                className="replay-seek"
                type="range"
                min={0}
                max={Math.max(0, steps.length - 1)}
                value={pos}
                aria-label="回放進度"
                onChange={(e) => {
                  setPlaying(false);
                  setPos(Number(e.target.value));
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default ReplayViewer;
