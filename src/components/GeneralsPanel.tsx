import React, { useState } from 'react';
import { EQUIPMENT_MAP } from '../data/equipment';
import { getCommandCap } from '../data/generals';
import { canLearnStratagem, getMaxStratagemSlots, STRATAGEMS, STRATAGEM_MAP } from '../data/stratagems';
import { FactionEconomy, GameMode, General } from '../types/game';

interface GeneralsPanelProps {
  mode: GameMode;
  generals: General[];
  prisoners: General[];
  economy: FactionEconomy;
  shopSaleActive: boolean;
  onUpgradeGeneralGold: (generalId: string) => void;
  onBreakthroughRank: (generalId: string) => void;
  onToggleStratagem: (generalId: string, stratId: string) => void;
  onEquipItem: (generalId: string, eqId: string) => void;
  onHandlePrisoner: (generalId: string, action: 'recruit' | 'ransom' | 'hold' | 'execute') => void;
}

const RANK_NAMES = ['無', '偏將軍', '征西將軍', '大將軍／軍師祭酒'];

export const GeneralsPanel: React.FC<GeneralsPanelProps> = ({
  mode,
  generals,
  prisoners,
  economy,
  shopSaleActive,
  onUpgradeGeneralGold,
  onBreakthroughRank,
  onToggleStratagem,
  onEquipItem,
  onHandlePrisoner,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(generals[0]?.id || null);

  return (
    <div className="panel-stack">
      <div className="section-label">麾下武將（{generals.length} 名）｜雙軌升級・官職突破・計謀與裝備</div>
      {generals.map((g) => {
        const baseCost = g.level * (mode === 'battle_royale' ? 100 : 150);
        const levelCost = shopSaleActive ? Math.round(baseCost * 0.5) : baseCost;
        const canBreakthrough =
          (g.rank === 0 && g.level >= 10) ||
          (g.rank === 1 && g.level >= 20) ||
          (g.rank === 2 && g.level >= 30);
        const maxSlots = getMaxStratagemSlots(g.stats.zhi);
        const isOpen = expandedId === g.id;

        return (
          <div key={g.id} className="gen-card">
            <div className="gen-head" onClick={() => setExpandedId(isOpen ? null : g.id)}>
              <div>
                <strong>{g.name}</strong>{' '}
                <span className="badge">Lv.{g.level}</span>{' '}
                <span className="badge">{RANK_NAMES[g.rank]}</span>
                {g.restTurns > 0 && <span className="badge warn">休養 {g.restTurns} 回</span>}
              </div>
              <div className="gen-mini-stats">
                武{g.stats.wu} 統{g.stats.tong} 智{g.stats.zhi} 政{g.stats.zheng} 魅{g.stats.mei}｜體{' '}
                {g.stamina}/{g.maxStamina}
              </div>
            </div>

            {isOpen && (
              <div className="gen-body">
                <div className="stat-pills">
                  <span>統兵上限 {getCommandCap(g)}</span>
                  <span>EXP {g.exp}/{g.level * 100}</span>
                  <span>忠誠 {g.loyalty}</span>
                </div>

                <div className="btn-wrap">
                  <button
                    className="btn-primary btn-sm"
                    disabled={g.level >= 30 || economy.gold < levelCost}
                    onClick={() => onUpgradeGeneralGold(g.id)}
                  >
                    花費 {levelCost} 金直升 Lv.{Math.min(30, g.level + 1)}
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
                    <span>攻城 {g.tasks.siegesWon}/5</span>
                    <span>單挑勝 {g.tasks.duelsWon}/3</span>
                    <span>計謀命中 {g.tasks.stratagemsHit}/10</span>
                    <span>殲敵 {g.tasks.troopsKilled}/10000</span>
                  </div>
                </div>

                <div className="sub-box">
                  <div className="sub-title">
                    計謀裝備（{g.equippedStratagems.length}/{maxSlots} 格｜智力門檻 50/70/85/92）
                  </div>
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
                  <div className="sub-title">
                    裝備槽：武器[{g.equipment.weapon ? EQUIPMENT_MAP[g.equipment.weapon]?.name : '無'}]
                    ｜坐騎[{g.equipment.horse ? EQUIPMENT_MAP[g.equipment.horse]?.name : '無'}]
                    ｜兵書[{g.equipment.book ? EQUIPMENT_MAP[g.equipment.book]?.name : '無'}]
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

      {/* Prisoners */}
      {prisoners.length > 0 && (
        <div className="sub-box">
          <div className="section-label">俘虜處置（{prisoners.length} 名）</div>
          {prisoners.map((p) => (
            <div key={p.id} className="prisoner-row">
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
