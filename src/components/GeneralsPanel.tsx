import React, { useState } from 'react';
import { EQUIPMENT_MAP, GENERAL_BONDS } from '../data/equipment';
import { getGeneralDeed } from '../data/deeds';
import { GENERAL_SEEDS, getCommandCap, getShopPrice, UPGRADE_TASK_THRESHOLDS } from '../data/generals';
import { canLearnStratagem, getMaxStratagemSlots, STRATAGEMS, STRATAGEM_MAP } from '../data/stratagems';
import { formatTroops } from '../utils/format';
import { generalLocationLabel, isGeneralTransferring } from '../utils/transfer';
import { GeneralAvatar } from './GeneralAvatar';
import { learnableStratagemsFor, stratagemLearnLevel } from '../utils/round11';
import { FactionEconomy, GameMode, General, MapNode } from '../types/game';

const GENERAL_NAME_MAP: Record<string, string> = Object.fromEntries(
  GENERAL_SEEDS.map((s) => [s.id, s.name])
);

interface GeneralsPanelProps {
  mode: GameMode;
  generals: General[];
  prisoners: General[];
  capturedGenerals?: General[]; // 第九輪：我方被俘武將（明確顯示被誰俘、關在哪）
  economy: FactionEconomy;
  shopSaleActive: boolean;
  // 第五輪：調度要知道地圖（城名、路徑）與現在回合／時間
  nodes: MapNode[];
  turn: number;
  nowMs: number;
  onTransferGeneral: (generalId: string, destCityId: string) => void;
  onFocusGeneral?: (general: General) => void; // 第十六輪點武將捲地圖
  onUpgradeGeneralGold: (generalId: string) => void;
  onBreakthroughRank: (generalId: string) => void;
  onToggleStratagem: (generalId: string, stratId: string) => void;
  onEquipItem: (generalId: string, eqId: string) => void;
  onHandlePrisoner: (generalId: string, action: 'recruit' | 'ransom' | 'hold' | 'execute' | 'release') => void;
}

const RANK_NAMES = ['無', '偏將軍', '征西將軍', '大將軍／軍師祭酒'];

export const GeneralsPanel: React.FC<GeneralsPanelProps> = ({
  mode,
  generals,
  prisoners,
  capturedGenerals = [],
  economy,
  shopSaleActive,
  nodes,
  turn,
  nowMs,
  onTransferGeneral,
  onFocusGeneral,
  onUpgradeGeneralGold,
  onBreakthroughRank,
  onToggleStratagem,
  onEquipItem,
  onHandlePrisoner,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(generals[0]?.id || null);
  const [transferDest, setTransferDest] = useState<Record<string, string>>({});
  const ownCities = nodes.filter((n) => n.owner === economy.faction);

  return (
    <div className="panel-stack">
      <div className="section-label">麾下武將（{generals.length} 名）｜雙軌升級・官職突破・計謀與裝備</div>
      <div className="hint-text">
        📍 每位武將同一時間只在一個地方：出征只能從他所在的城出兵；要調去別城，選目的地、沿路走過去（每段路 1 回合／大亂鬥 15 秒），路上不能同時打仗。
      </div>
      {generals.map((g) => {
        const baseCost = getShopPrice(g.priceTier);
        const levelCost = shopSaleActive ? Math.round(baseCost * 0.5) : baseCost;
        const canBreakthrough =
          (g.rank === 0 && g.level >= 10) ||
          (g.rank === 1 && g.level >= 20) ||
          (g.rank === 2 && g.level >= 30);
        const maxSlots = getMaxStratagemSlots(g.stats.zhi);
        const isOpen = expandedId === g.id;
        const transferring = isGeneralTransferring(g);
        const location = generalLocationLabel(g, nodes, turn, nowMs, mode);

        return (
          <div key={g.id} className="gen-card">
            <div className="gen-head" onClick={() => setExpandedId(isOpen ? null : g.id)}>
              {/* 第五輪：頭像——武將列表每個人都有頭像 */}
              <GeneralAvatar generalId={g.id} name={g.name} faction={g.faction} primaryStat={g.primaryStat} size={44} />
              <div>
                <strong>{g.name}</strong>{' '}
                <span className="badge">Lv.{g.level}</span>{' '}
                <span className="badge">{RANK_NAMES[g.rank]}</span>
                {g.restTurns > 0 && <span className="badge warn">休養 {g.restTurns} 回</span>}
                <div className="gen-location">📍 {location}</div>
                {onFocusGeneral && g.cityId && (
                  <button type="button" className="btn-mini" onClick={(e) => { e.stopPropagation(); onFocusGeneral(g); }}>
                    🗺 捲地圖到{g.name}所在城
                  </button>
                )}
              </div>
              <div className="gen-mini-stats">
                武{g.stats.wu} 統{g.stats.tong} 智{g.stats.zhi} 政{g.stats.zheng} 魅{g.stats.mei}｜體{' '}
                {g.stamina}/{g.maxStamina}
              </div>
            </div>

            {isOpen && (
              <div className="gen-body">
                {/* 第五輪：英勇事蹟 */}
                <div className="sub-box">
                  <div className="sub-title">🏅 英勇事蹟</div>
                  <div className="deed-text">{g.title ? `「${g.title}」——` : ''}{g.customDeed || getGeneralDeed(g.id)}</div>
                </div>

                {/* 第五輪：人員調動 */}
                <div className="sub-box">
                  <div className="sub-title">🚶 人員調動（{location}）</div>
                  {transferring ? (
                    <div className="hint-text">
                      行軍中，不能再調動，也不能從別城出征。等他抵達目的地再說。
                    </div>
                  ) : (
                    <div className="row-inline">
                      <select
                        value={transferDest[g.id] || ''}
                        onChange={(e) => setTransferDest((prev) => ({ ...prev, [g.id]: e.target.value }))}
                      >
                        <option value="">選要去的己方城…</option>
                        {ownCities
                          .filter((n) => n.id !== g.cityId)
                          .map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.name}
                            </option>
                          ))}
                      </select>
                      <button
                        className="btn-secondary btn-sm"
                        disabled={!transferDest[g.id]}
                        onClick={() => transferDest[g.id] && onTransferGeneral(g.id, transferDest[g.id])}
                      >
                        調動前往
                      </button>
                    </div>
                  )}
                  <div className="hint-text">調動沿大地圖道路走，每經過一座城要 1 回合（大亂鬥 15 秒／段）。</div>
                </div>

                <div className="stat-pills">
                  <span>統兵上限 {formatTroops(getCommandCap(g))}</span>
                  <span>EXP {g.exp}/{g.level * 100}</span>
                  <span>忠誠 {g.loyalty}</span>
                </div>

                <div className="btn-wrap">
                  <button
                    className="btn-primary btn-sm"
                    disabled={g.level >= 99 || economy.gold < levelCost}
                    onClick={() => onUpgradeGeneralGold(g.id)}
                  >
                    花費 {levelCost} 金直升 Lv.{Math.min(99, g.level + 1)}
                  </button>
                  {canBreakthrough && (
                    <button
                      className="btn-warning btn-sm"
                      disabled={economy.gold < (g.rank + 1) * 500}
                      onClick={() => onBreakthroughRank(g.id)}
                    >
                      官職突破→{RANK_NAMES[g.rank + 1]}（{(g.rank + 1) * 500}金）
                    </button>
                  )}
                </div>

                <div className="sub-box">
                  <div className="sub-title">純數據挑戰任務（達成即免費升 1 級）</div>
                  <div className="task-grid">
                    <span>攻城 {g.tasks.siegesWon}/{UPGRADE_TASK_THRESHOLDS.siege}</span>
                    <span>單挑勝 {g.tasks.duelsWon}/{UPGRADE_TASK_THRESHOLDS.duelWin}</span>
                    <span>計謀命中 {g.tasks.stratagemsHit}/{UPGRADE_TASK_THRESHOLDS.stratagemHit}</span>
                    <span>殲敵 {formatTroops(g.tasks.troopsKilled)}/{formatTroops(UPGRADE_TASK_THRESHOLDS.kills)}</span>
                  </div>
                </div>

                <div className="sub-box">
                  <div className="sub-title">
                    計謀裝備（{g.equippedStratagems.length}/{maxSlots} 格｜智力門檻 50/70/85/92）
                  </div>
                  <div className="hint-text">點按為此武將裝備／卸下計謀（戰鬥中才能施放，★為專屬計謀）。升級成長：Lv5/10/15/20 解鎖更高階計謀學習（智力門檻 50/70/85/92），現在可學：{learnableStratagemsFor(g).map((s) => `${s.name}(Lv${stratagemLearnLevel(s.id)})`).join('、') || '無（等級或計謀格不足）'}。神兵名馬在商店購買後於下方裝備，數值直接加到武將身上。</div>
                  <div className="btn-wrap">
                    {STRATAGEMS.filter((s) => canLearnStratagem(g.id, g.stats.zhi, s.id)).map((s) => {
                      const eq = g.equippedStratagems.includes(s.id);
                      const isSig = s.signatureGenerals.includes(g.id);
                      return (
                        <button
                          key={s.id}
                          className={`btn-mini ${eq ? 'active' : ''}`}
                          onClick={() => onToggleStratagem(g.id, s.id)}
                          title={`${s.effectDesc}｜專屬：${s.signatureDesc}`}
                        >
                          {isSig ? '★' : ''}
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sub-box">
                  <div className="sub-title">羈絆（成員同隊上陣即觸發，效果見各羈絆說明）</div>
                  {GENERAL_BONDS.filter((b) => b.generalIds.includes(g.id)).length === 0 ? (
                    <div className="hint-text">此武將沒有羈絆。</div>
                  ) : (
                    GENERAL_BONDS.filter((b) => b.generalIds.includes(g.id)).map((b) => {
                      const ownedIds = b.generalIds.filter((id) =>
                        generals.some((og) => og.id === id)
                      );
                      const active = ownedIds.length >= b.minCount;
                      return (
                        <div key={b.id} className="hint-text">
                          <strong>{b.name}</strong>（{b.desc}）｜成員：
                          {b.generalIds
                            .map((id) =>
                              ownedIds.includes(id)
                                ? `${GENERAL_NAME_MAP[id] || id}✓`
                                : `${GENERAL_NAME_MAP[id] || id}（未招募）`
                            )
                            .join('、')}
                          {active
                            ? ' —— 已集齊，上陣同隊即觸發'
                            : ` —— 已有 ${ownedIds.length}/${b.minCount} 名`}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="sub-box">
                  <div className="sub-title">
                    裝備槽：武器[{g.equipment.weapon ? EQUIPMENT_MAP[g.equipment.weapon]?.name : '無'}]
                    ｜坐騎[{g.equipment.horse ? EQUIPMENT_MAP[g.equipment.horse]?.name : '無'}]
                    ｜兵書[{g.equipment.book ? EQUIPMENT_MAP[g.equipment.book]?.name : '無'}]
                    ｜國寶[{g.equipment.treasure ? EQUIPMENT_MAP[g.equipment.treasure]?.name : '無'}]
                  </div>
                  {economy.inventoryEquipment.length > 0 ? (
                    <div className="btn-wrap">
                      {economy.inventoryEquipment.map((eqId, idx) => {
                        const item = EQUIPMENT_MAP[eqId];
                        if (!item) return null;
                        return (
                          <button
                            key={`${eqId}-${idx}`}
                            className="btn-mini"
                            onClick={() => onEquipItem(g.id, eqId)}
                            title={item.effectDesc}
                          >
                            裝備 {item.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="hint-text">倉庫暫無神兵名馬（可至商店購買或奪取寶箱）</div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* 第九輪：我方被俘武將——戰敗被俘要看得到，不會憑空消失 */}
      {capturedGenerals.length > 0 && (
        <div className="sub-box">
          <div className="section-label">⛓ 我方被俘武將（{capturedGenerals.length} 名）</div>
          {capturedGenerals.map((g) => (
            <div key={g.id} className="prisoner-row">
              <GeneralAvatar generalId={g.id} name={g.name} faction={g.faction} primaryStat={g.primaryStat} size={36} />
              <span>
                <strong>{g.name}</strong> 被俘，關押於{nodes.find((n) => n.id === g.cityId)?.name ?? '敵營'}
                （被俘期間不能出征；對方釋放或招降後才會回來）
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Prisoners */}
      {prisoners.length > 0 && (
        <div className="sub-box">
          <div className="section-label">俘虜處置（{prisoners.length} 名）</div>
          {prisoners.map((p) => (
            <div key={p.id} className="prisoner-row">
              <GeneralAvatar generalId={p.id} name={p.name} faction={p.faction} primaryStat={p.primaryStat} size={36} />
              <span>
                <strong>{p.name}</strong>（武{p.stats.wu} 智{p.stats.zhi} 忠{p.loyalty}）
              </span>
              <div className="btn-wrap">
                <button className="btn-mini" onClick={() => onHandlePrisoner(p.id, 'recruit')}>
                  招降
                </button>
                <button className="btn-mini" onClick={() => onHandlePrisoner(p.id, 'ransom')}>
                  贖金(+500金)
                </button>
                <button className="btn-mini" onClick={() => onHandlePrisoner(p.id, 'hold')}>
                  羈押
                </button>
                <button className="btn-mini" onClick={() => onHandlePrisoner(p.id, 'release')}>
                  釋放（無償放回原勢力）
                </button>
                <button className="btn-danger btn-mini" onClick={() => onHandlePrisoner(p.id, 'execute')}>
                  斬首(敵士氣-20)
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
