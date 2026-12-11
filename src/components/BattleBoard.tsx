import React, { useEffect, useMemo, useState } from 'react';
import { WEATHER_INFO } from '../data/equipment';
import { FACTION_META } from '../data/maps';
import { STRATAGEM_MAP } from '../data/stratagems';
import { FORMATIONS, TERRAIN_INFO, UNIT_MAP } from '../data/units';
import {
  attackBattleUnit,
  attackGateOrWall,
  castBattleStratagem,
  closeDuelModal,
  endBattleSideTurn,
  moveBattleUnit,
  resolveDuelRound,
  resolveFullAutoBattle,
  startBattleDuel,
  switchUnitFormation,
} from '../engine/battleEngine';
import {
  calculateStratagemChance,
  getEffectiveStats,
  getReachableTiles,
  getUnitAttackRange,
  manhattan,
} from '../engine/combat';
import { BattleState, DuelMove, FormationId } from '../types/game';

interface BattleBoardProps {
  battle: BattleState;
  onUpdateBattle: (next: BattleState) => void;
  onFinishBattle: (finalState: BattleState) => void;
}

export const BattleBoard: React.FC<BattleBoardProps> = ({
  battle,
  onUpdateBattle,
  onFinishBattle,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    battle.selectedUnitId || battle.units.find((u) => u.side === battle.activeSide && u.troops > 0)?.id || null
  );
  const [castingStratagemId, setCastingStratagemId] = useState<string | null>(null);
  // 操作提示：點到射程外／行動已用完／計謀目標無效時顯示原因，不再靜默無反應
  const [hint, setHint] = useState<string | null>(null);

  // 新戰鬥開始時重選部隊（舊 selectedId 可能指向上一場的部隊）
  useEffect(() => {
    setSelectedId(
      battle.selectedUnitId || battle.units.find((u) => u.side === battle.activeSide && u.troops > 0)?.id || null
    );
    setCastingStratagemId(null);
  }, [battle.id]);

  const selectedUnit = useMemo(
    () => battle.units.find((u) => u.id === selectedId && u.troops > 0) || null,
    [battle.units, selectedId]
  );

  const reachable = useMemo(() => {
    if (!selectedUnit || selectedUnit.moved || selectedUnit.side !== battle.activeSide) {
      return new Set<string>();
    }
    return getReachableTiles(battle, selectedUnit);
  }, [battle, selectedUnit]);

  const attackRange = useMemo(() => {
    if (!selectedUnit) return { min: 1, max: 1 };
    return getUnitAttackRange(selectedUnit, battle.terrain[selectedUnit.y][selectedUnit.x]);
  }, [battle.terrain, selectedUnit]);

  // 伏兵只對所屬方（玩家方）可見，不依回合行動方
  const playerSide = battle.isAutoAttacker ? 'defender' : 'attacker';

  const wallCol = battle.gridSize - 4;
  const canHitGate =
    battle.isSiege &&
    battle.gateHp > 0 &&
    selectedUnit &&
    selectedUnit.side === 'attacker' &&
    selectedUnit.side === battle.activeSide &&
    !selectedUnit.acted &&
    Math.abs(wallCol - selectedUnit.x) >= attackRange.min &&
    Math.abs(wallCol - selectedUnit.x) <= attackRange.max;

  const handleTileClick = (x: number, y: number) => {
    if (battle.finished || battle.duel) return;
    const occupant = battle.units.find(
      (u) => u.troops > 0 && u.x === x && u.y === y && (!u.status.hidden || u.side === playerSide)
    );

    // If casting a targeted stratagem
    if (castingStratagemId && selectedUnit) {
      const sDef = STRATAGEM_MAP[castingStratagemId];
      if (occupant && sDef) {
        const isFriendlySkill = castingStratagemId === 'reverse_host';
        const dist = manhattan(selectedUnit.x, selectedUnit.y, occupant.x, occupant.y);
        const rightSide = isFriendlySkill
          ? occupant.side === selectedUnit.side && occupant.id !== selectedUnit.id
          : occupant.side !== selectedUnit.side;
        if (rightSide && dist <= sDef.range) {
          onUpdateBattle(castBattleStratagem(battle, selectedUnit.id, castingStratagemId, occupant.id));
          setCastingStratagemId(null);
          setHint(null);
          return;
        }
        // 目標無效要給理由，不再靜默取消（挑釁點錯目標、超出射程都曾被誤認為按鈕壞了）
        setHint(
          !rightSide
            ? `「${sDef.name}」需指定${isFriendlySkill ? '友軍殘部' : '敵軍'}，點到的是${occupant.side === selectedUnit.side ? '友軍' : '敵軍'}。`
            : `「${sDef.name}」目標超出射程（距離 ${dist} 格，射程 ${sDef.range} 格）。`
        );
      } else {
        setHint('已取消施放，請重新點選計謀。');
      }
      setCastingStratagemId(null);
      return;
    }

    // Select own unit
    if (occupant && occupant.side === battle.activeSide) {
      setSelectedId(occupant.id);
      setHint(null);
      return;
    }

    // Attack enemy unit
    if (occupant && selectedUnit && selectedUnit.side === battle.activeSide && occupant.side !== selectedUnit.side) {
      if (selectedUnit.acted) {
        setHint('本回合行動已用完，請按「結束本回合」。');
        return;
      }
      const dist = manhattan(selectedUnit.x, selectedUnit.y, occupant.x, occupant.y);
      if (dist >= attackRange.min && dist <= attackRange.max) {
        onUpdateBattle(attackBattleUnit(battle, selectedUnit.id, occupant.id));
        setHint(null);
        return;
      }
      setHint(
        `目標超出射程：${occupant.generalName} 距離 ${dist} 格，${selectedUnit.generalName}（${UNIT_MAP[selectedUnit.unitId]?.name}）射程 ${attackRange.min}-${attackRange.max} 格，請先移動靠近。`
      );
      return;
    }

    // Move selected unit
    if (!occupant && selectedUnit && !selectedUnit.moved && reachable.has(`${x},${y}`)) {
      onUpdateBattle(moveBattleUnit(battle, selectedUnit.id, x, y));
      setHint(null);
    } else if (!occupant && selectedUnit && selectedUnit.acted) {
      setHint('本回合行動已用完，請按「結束本回合」。');
    } else if (!occupant && selectedUnit && !selectedUnit.moved) {
      setHint('該格超出移動範圍，請點選亮起的格子。');
    }
  };

  const handleCastStratagemClick = (stratId: string) => {
    if (!selectedUnit || selectedUnit.acted || selectedUnit.side !== battle.activeSide) return;
    const sDef = STRATAGEM_MAP[stratId];
    if (!sDef) return;
    if (sDef.range === 0 || sDef.range === 99) {
      onUpdateBattle(castBattleStratagem(battle, selectedUnit.id, stratId));
      setCastingStratagemId(null);
    } else {
      setCastingStratagemId(castingStratagemId === stratId ? null : stratId);
    }
  };

  const handleCloseDuel = () => {
    // 單挑勝已由引擎在 resolveDuelRound 結算時記入 duelWinsByGeneral，
    // 戰後由 App 寫入任務；此處只關窗，不再另行回報（舊寫法先點「確認戰果」就漏計）
    onUpdateBattle(closeDuelModal(battle));
  };

  const adjacentEnemy =
    selectedUnit && !selectedUnit.acted && selectedUnit.side === battle.activeSide
      ? battle.units.find(
          (u) =>
            u.side !== selectedUnit.side &&
            u.troops > 0 &&
            manhattan(u.x, u.y, selectedUnit.x, selectedUnit.y) === 1
        )
      : null;

  const bgUrl = battle.isSiege ? './bg/battle-siege-bg.jpg' : './bg/battle-field-bg.jpg';

  return (
    <div
      className="battle-overlay"
      style={{
        backgroundImage: `linear-gradient(rgba(14, 10, 7, 0.52), rgba(14, 10, 7, 0.72)), url(${bgUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <div className="battle-modal">
        {/* Top Header */}
        <div className="battle-header">
          <div>
            <h2>
              戰場：{battle.targetNodeName}（{battle.gridSize}×{battle.gridSize}{' '}
              {battle.isSiege ? '攻城戰' : '野戰'}）
            </h2>
            <div className="battle-meta">
              <span>第 {battle.turn} 回合</span>
              <span>行動方：{battle.activeSide === 'attacker' ? '攻方' : '守方'}</span>
              <span>
                天氣：{WEATHER_INFO[battle.weather].name}（{WEATHER_INFO[battle.weather].desc}）
              </span>
              {battle.isSiege && (
                <span>
                  城門 HP：{battle.gateHp}/{battle.maxGateHp}｜城牆 HP：{battle.wallHp}/
                  {battle.maxWallHp}
                </span>
              )}
            </div>
          </div>
          <div className="battle-header-actions">
            {!battle.finished && (
              <>
                <button
                  className="btn-secondary"
                  onClick={() => onUpdateBattle(resolveFullAutoBattle(battle))}
                >
                  一鍵自動結算
                </button>
                <button
                  className="btn-primary"
                  onClick={() => onUpdateBattle(endBattleSideTurn(battle))}
                >
                  結束本回合
                </button>
              </>
            )}
            {battle.finished && (
              <button className="btn-primary" onClick={() => onFinishBattle(battle)}>
                確認戰果並返回大地圖
              </button>
            )}
          </div>
        </div>

        <div className="battle-body">
          {/* Square Grid */}
          <div
            className="grid-panel"
            style={{
              backgroundImage: `linear-gradient(rgba(16, 12, 8, 0.32), rgba(16, 12, 8, 0.48)), url(${bgUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            <div
              className="square-grid"
              style={{
                gridTemplateColumns: `repeat(${battle.gridSize}, 1fr)`,
              }}
            >
              {battle.terrain.map((row, y) =>
                row.map((t, x) => {
                  const unit = battle.units.find(
                    (u) => u.troops > 0 && u.x === x && u.y === y && (!u.status.hidden || u.side === playerSide)
                  );
                  const isReach = reachable.has(`${x},${y}`);
                  const isSelected = unit && unit.id === selectedUnit?.id;
                  const inAtkRange =
                    selectedUnit &&
                    !selectedUnit.acted &&
                    unit &&
                    unit.side !== selectedUnit.side &&
                    manhattan(selectedUnit.x, selectedUnit.y, x, y) >= attackRange.min &&
                    manhattan(selectedUnit.x, selectedUnit.y, x, y) <= attackRange.max;
                  const inStratRange =
                    castingStratagemId &&
                    selectedUnit &&
                    unit &&
                    manhattan(selectedUnit.x, selectedUnit.y, x, y) <=
                      (STRATAGEM_MAP[castingStratagemId]?.range || 0);

                  const terrainIcon =
                    t === 'forest'
                      ? '🌲'
                      : t === 'mountain'
                      ? '⛰'
                      : t === 'water'
                      ? '🌊'
                      : t === 'wall'
                      ? '🏯'
                      : '';

                  return (
                    <div
                      key={`${x}-${y}`}
                      className={`grid-tile terrain-${t} ${isReach ? 'tile-reach' : ''} ${
                        inAtkRange ? 'tile-attackable' : ''
                      } ${inStratRange ? 'tile-strat' : ''} ${isSelected ? 'tile-selected' : ''}`}
                      onClick={() => handleTileClick(x, y)}
                      title={`(${x},${y}) ${TERRAIN_INFO[t].name}: ${TERRAIN_INFO[t].desc}`}
                    >
                      {terrainIcon && !unit && <span className="tile-icon">{terrainIcon}</span>}
                      <span className="tile-terrain-tag">
                        {t === 'plain' ? '' : TERRAIN_INFO[t].name.slice(0, 1)}
                      </span>
                      {unit && (
                        <div
                          className={`unit-token side-${unit.side} ${unit.acted ? 'acted' : ''}`}
                          style={{
                            borderColor: FACTION_META[unit.faction].color,
                            backgroundColor: FACTION_META[unit.faction].bg,
                          }}
                        >
                          <div className="token-name">{unit.generalName}</div>
                          <div className="token-troops">{unit.troops}</div>
                          <div className="token-sub">
                            {UNIT_MAP[unit.unitId]?.name.slice(0, 3)}
                            {unit.status.confusedTurns > 0 ? ' 暈' : ''}
                            {unit.status.burnTurns > 0 ? ' 火' : ''}
                            {unit.status.chainedTurns > 0 ? ' 鎖' : ''}
                            {unit.status.hidden ? ' 伏' : ''}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="terrain-legend">
              <span>平地(防0%)</span>
              <span>樹林(防+15% 伏兵/火+30%)</span>
              <span>山地(防+25% 高打低+15%)</span>
              <span>水域(水軍+30% 非水軍攻-20%)</span>
              <span>城牆(防+40% 守弓+1程)</span>
            </div>
          </div>

          {/* Right Controls & Logs */}
          <div className="battle-sidebar">
            {selectedUnit ? (
              <div className="unit-inspector">
                <div className="inspector-title">
                  <strong>{selectedUnit.generalName}</strong>
                  <span>{UNIT_MAP[selectedUnit.unitId]?.name}</span>
                </div>
                <div className="stat-pills">
                  <span>兵力 {selectedUnit.troops}/{selectedUnit.maxTroops}</span>
                  <span>體力 {selectedUnit.stamina}/{selectedUnit.maxStamina}</span>
                  <span>士氣 {selectedUnit.morale}</span>
                  <span>陣型 {FORMATIONS[selectedUnit.formation].name}</span>
                </div>
                <div className="stat-pills">
                  {(() => {
                    const es = getEffectiveStats(selectedUnit, battle.units);
                    return (
                      <>
                        <span>武 {es.wu}</span>
                        <span>統 {es.tong}</span>
                        <span>智 {es.zhi}</span>
                      </>
                    );
                  })()}
                </div>

                {/* Actions */}
                <div className="action-section">
                  <div className="section-label">戰鬥指令</div>
                  <div className="btn-wrap">
                    {canHitGate && (
                      <button
                        className="btn-warning"
                        onClick={() => onUpdateBattle(attackGateOrWall(battle, selectedUnit.id))}
                      >
                        猛攻城門／城牆
                      </button>
                    )}
                    {adjacentEnemy && (
                      <button
                        className="btn-danger"
                        onClick={() =>
                          onUpdateBattle(startBattleDuel(battle, selectedUnit.id, adjacentEnemy.id))
                        }
                      >
                        發起單挑（vs {adjacentEnemy.generalName}）
                      </button>
                    )}
                  </div>
                  {hint && <div className="hint-text">💡 {hint}</div>}
                  {!hint && !canHitGate && !adjacentEnemy && selectedUnit.side === battle.activeSide && (
                    <div className="hint-text">
                      {selectedUnit.acted
                        ? '本回合行動已用完，請按「結束本回合」。'
                        : '提示：移動到敵軍旁（射程內）點選敵軍即可攻擊；靠近城牆可猛攻城門；單挑需與敵軍鄰接。'}
                    </div>
                  )}
                </div>

                {/* Stratagems */}
                <div className="action-section">
                  <div className="section-label">
                    計謀施放 {castingStratagemId ? '（請點選戰場上目標）' : ''}
                  </div>
                  <div className="btn-wrap">
                    {selectedUnit.equippedStratagems
                      .filter((id) => STRATAGEM_MAP[id]?.scope !== 'strategic')
                      .map((id) => {
                        const s = STRATAGEM_MAP[id];
                        const cd = selectedUnit.cooldowns[id] || 0;
                        return (
                          <button
                            key={id}
                            disabled={selectedUnit.acted || selectedUnit.side !== battle.activeSide || cd > 0}
                            className={`btn-strat ${castingStratagemId === id ? 'active' : ''}`}
                            onClick={() => handleCastStratagemClick(id)}
                            title={`${s.effectDesc}｜專屬：${s.signatureDesc}`}
                          >
                            {s.name} (體{s.staminaCost}
                            {cd > 0 ? ` CD${cd}` : ''})
                          </button>
                        );
                      })}
                  </div>
                  {castingStratagemId && adjacentEnemy && (
                    <div className="hint-text">
                      {(() => {
                        const ch = calculateStratagemChance(
                          selectedUnit,
                          adjacentEnemy,
                          battle.units,
                          castingStratagemId
                        );
                        return `預估對 ${adjacentEnemy.generalName}：命中 ${Math.round(
                          ch.successRate * 100
                        )}%｜識破 ${Math.round(ch.seeThroughRate * 100)}%`;
                      })()}
                    </div>
                  )}
                </div>

                {/* 8 Formations */}
                <div className="action-section">
                  <div className="section-label">切換八陣（耗體 5）</div>
                  <div className="btn-wrap">
                    {(Object.keys(FORMATIONS) as FormationId[]).map((fid) => {
                      const f = FORMATIONS[fid];
                      const locked =
                        f.zhiReq && getEffectiveStats(selectedUnit, battle.units).zhi < f.zhiReq;
                      return (
                        <button
                          key={fid}
                          disabled={Boolean(locked) || selectedUnit.acted || selectedUnit.side !== battle.activeSide || selectedUnit.formation === fid}
                          className={`btn-mini ${selectedUnit.formation === fid ? 'active' : ''}`}
                          onClick={() =>
                            onUpdateBattle(switchUnitFormation(battle, selectedUnit.id, fid))
                          }
                          title={f.desc}
                        >
                          {f.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="hint-text">點擊棋盤上的己方部隊進行移動、攻擊或施計。</div>
            )}

            <div className="battle-log-box">
              <div className="section-label">戰報紀錄</div>
              <div className="log-list">
                {battle.logs
                  .slice()
                  .reverse()
                  .map((line, i) => (
                    <div key={i} className="log-line">
                      {line}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>

        {/* 5-Round Duel Modal */}
        {battle.duel && (
          <div className="duel-overlay">
            <div className="duel-card">
              <h3>武將單挑（第 {battle.duel.round} / 5 回合）</h3>
              <div className="duel-bars">
                <div>
                  <strong>{battle.duel.attackerName}</strong>（武 {battle.duel.attackerWu}）
                  <div>
                    HP: {battle.duel.attackerHp}/{battle.duel.attackerMaxHp}｜體力:{' '}
                    {battle.duel.attackerStamina}
                  </div>
                </div>
                <div className="vs-badge">VS</div>
                <div>
                  <strong>{battle.duel.defenderName}</strong>（武 {battle.duel.defenderWu}）
                  <div>
                    HP: {battle.duel.defenderHp}/{battle.duel.defenderMaxHp}｜體力:{' '}
                    {battle.duel.defenderStamina}
                  </div>
                </div>
              </div>

              {!battle.duel.finished ? (
                <div className="duel-moves">
                  {(
                    [
                      ['heavy', '猛攻（高傷、怕防禦反擊）'],
                      ['defend', '防禦（減傷60%並反擊猛攻）'],
                      ['ultimate', '必殺（耗體20、破防1.6倍、怕猛攻打斷）'],
                      ['trick', '暗器／拖刀計（HP<40%必中1.5倍，限1次）'],
                    ] as [DuelMove, string][]
                  ).map(([mv, desc]) => (
                    <button
                      key={mv}
                      className="btn-secondary"
                      disabled={
                        (mv === 'ultimate' && battle.duel!.attackerStamina < 20) ||
                        (mv === 'trick' &&
                          (battle.duel!.attackerTrickUsed ||
                            battle.duel!.attackerHp >= battle.duel!.attackerMaxHp * 0.4))
                      }
                      onClick={() => onUpdateBattle(resolveDuelRound(battle, mv))}
                    >
                      {desc}
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  className="btn-primary"
                  onClick={handleCloseDuel}
                >
                  結束單挑並返回戰場
                </button>
              )}

              <div className="log-list small">
                {battle.duel.logs.map((l, idx) => (
                  <div key={idx} className="log-line">
                    {l}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
