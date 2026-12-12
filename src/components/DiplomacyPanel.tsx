import React, { useState } from 'react';
import { DIPLOMACY_EFFECTS, EMPEROR_HOLDER_BONUS } from '../types/game';
import { FACTION_META } from '../data/maps';
import { DiplomacyRelation, FactionId, GameMode } from '../types/game';

interface DiplomacyPanelProps {
  playerFaction: FactionId;
  activeFactions: FactionId[];
  relations: DiplomacyRelation[];
  holdsEmperor: boolean;
  actionPoints: number;
  turn: number;
  mode: GameMode;
  nowMs: number;
  onDiplomacyAction: (
    target: FactionId,
    action: 'truce' | 'ally' | 'tribute' | 'persuade' | 'edict_truce' | 'edict_coalition'
  ) => void;
  onStrategicStratagem: (
    target: FactionId,
    stratId:
      | 'burn_food'
      | 'sow_discord'
      | 'drive_tiger'
      | 'cut_supply'
      | 'feint_east'
      | 'besiege_wei'
      | 'borrow_path'
      | 'secret_chencang'
      | 'raid_supply'
  ) => void;
}

export const DiplomacyPanel: React.FC<DiplomacyPanelProps> = ({
  playerFaction,
  activeFactions,
  relations,
  holdsEmperor,
  actionPoints,
  turn,
  mode,
  nowMs,
  onDiplomacyAction,
  onStrategicStratagem,
}) => {
  const others = activeFactions.filter((f) => f !== playerFaction && f !== 'neutral');
  const [target, setTarget] = useState<FactionId>(others[0] || 'wei');

  const getRel = (f: FactionId) => {
    const r = relations.find(
      (x) =>
        (x.factionA === playerFaction && x.factionB === f) ||
        (x.factionB === playerFaction && x.factionA === f)
    );
    if (!r) return 'war';
    // 停戰／同盟有期限：大亂鬥看時間戳，快速遊戲看回合；過期視為交戰
    if (r.untilMs !== undefined) return nowMs < r.untilMs ? r.status : 'war';
    return r.untilTurn >= turn ? r.status : 'war';
  };

  return (
    <div className="panel-stack">
      <div className="sub-box">
        <div className="section-label">勢力外交（各耗 1 政令點）</div>
        <div className="btn-wrap">
          {others.map((f) => (
            <button
              key={f}
              className={`btn-mini ${target === f ? 'active' : ''}`}
              onClick={() => setTarget(f)}
            >
              {FACTION_META[f].name}（
              {getRel(f) === 'ally' ? '同盟' : getRel(f) === 'truce' ? '停戰' : '交戰'}）
            </button>
          ))}
        </div>

        <div className="btn-wrap" style={{ marginTop: 8 }}>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onDiplomacyAction(target, 'truce')}
          >
            停戰 3 回合
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onDiplomacyAction(target, 'ally')}
          >
            締結同盟
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onDiplomacyAction(target, 'tribute')}
          >
            索要貢金
          </button>
          <button
            className="btn-warning btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onDiplomacyAction(target, 'persuade')}
          >
            勸降（殘城適用）
          </button>
        </div>
        <div className="hint-text" style={{ marginTop: 8 }}>
          停戰期間 AI 不會進攻；同盟每回合貿易 +{DIPLOMACY_EFFECTS.ally.tradeBonus} 金。
        </div>
      </div>

      <div className="sub-box">
        <div className="section-label">
          挾天子以令諸侯（耗 2 政令）{holdsEmperor ? ' ✅ 已控制漢獻帝' : ' ❌ 未佔領獻帝所在城'}
        </div>
        {holdsEmperor && (
          <div className="hint-text" style={{ marginBottom: 6 }}>
            👑 挾天子加成：回合收入 ×{EMPEROR_HOLDER_BONUS.taxMult}；出征士氣 +
            {EMPEROR_HOLDER_BONUS.moraleBonus}。
          </div>
        )}
        <div className="btn-wrap">
          <button
            className="btn-warning btn-sm"
            disabled={!holdsEmperor || actionPoints < 2}
            onClick={() => onDiplomacyAction(target, 'edict_truce')}
          >
            天子詔書：強制停戰 3 回合
          </button>
          <button
            className="btn-danger btn-sm"
            disabled={!holdsEmperor || actionPoints < 2}
            onClick={() => onDiplomacyAction(target, 'edict_coalition')}
          >
            天子詔書：號召天下圍攻 {FACTION_META[target]?.name}
          </button>
        </div>
      </div>

      <div className="sub-box">
        <div className="section-label">大地圖戰略計謀（耗 1 政令）</div>
        <div className="btn-wrap">
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'burn_food')}
          >
            燒糧（毀敵 400 糧）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'sow_discord')}
          >
            離間（降敵將忠誠 20）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'cut_supply')}
          >
            釜底抽薪（敵連 3 回體/士-15）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'raid_supply')}
          >
            劫糧道（敵糧 −400、我方 +300 糧）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'drive_tiger')}
          >
            驅虎吞狼（強制兩敵互戰）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'feint_east')}
          >
            聲東擊西（假行軍混淆）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'besiege_wei')}
          >
            圍魏救趙（敵前線士氣-15）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'borrow_path')}
          >
            假途滅虢（借道突襲邊境弱城）
          </button>
          <button
            className="btn-secondary btn-sm"
            disabled={actionPoints < 1}
            onClick={() => onStrategicStratagem(target, 'secret_chencang')}
          >
            暗度陳倉（下次出兵無視關隘）
          </button>
        </div>
      </div>
    </div>
  );
};
