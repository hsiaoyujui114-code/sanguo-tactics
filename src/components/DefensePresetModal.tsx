import React, { useState } from 'react';
import { STRATAGEMS } from '../data/stratagems';
import {
  AiPolicy,
  DefensePreset,
  General,
  MapNode,
  StratagemTrigger,
  StratagemTriggerCondition,
} from '../types/game';

interface DefensePresetModalProps {
  node: MapNode;
  ownedGenerals: General[];
  onSave: (nodeId: string, preset: DefensePreset) => void;
  onClose: () => void;
}

const CONDITIONS: { id: StratagemTriggerCondition; label: string }[] = [
  { id: 'enemy_in_forest', label: '敵軍進入樹林' },
  { id: 'enemy_troops_2x', label: '敵兵 >= 我方 2 倍' },
  { id: 'enemy_high_wu_near', label: '敵方武力 >= 85 武將靠近' },
  { id: 'enemy_in_water', label: '敵軍進入水域' },
  { id: 'ally_low_hp', label: '我方兵力低於 30%' },
];

export const DefensePresetModal: React.FC<DefensePresetModalProps> = ({
  node,
  ownedGenerals,
  onSave,
  onClose,
}) => {
  const [preset, setPreset] = useState<DefensePreset>(() => structuredClone(node.defensePreset));
  const [placingGenId, setPlacingGenId] = useState<string | null>(
    node.defensePreset.generalIds[0] || null
  );

  // 攻城戰 10×10、牆列 x=6；野戰 8×8、無牆（與 battleEngine 的 isSiege 判定一致）
  const isSiege = node.type === 'city' || node.type === 'pass';
  const gridSize = isSiege ? 10 : 8;
  const wallCol = 6;

  const toggleGeneral = (gid: string) => {
    if (preset.generalIds.includes(gid) && placingGenId === gid) {
      setPlacingGenId(null);
    }
    setPreset((p) => {
      if (p.generalIds.includes(gid)) {
        return {
          ...p,
          generalIds: p.generalIds.filter((id) => id !== gid),
          gridPositions: p.gridPositions.filter((gp) => gp.generalId !== gid),
        };
      }
      if (p.generalIds.length >= 3) return p;
      return {
        ...p,
        generalIds: [...p.generalIds, gid],
      };
    });
  };

  const setPosition = (x: number, y: number) => {
    if (!placingGenId) return;
    // 牆格不可擺放；已有其他武將的格子也不可擺放
    if (isSiege && x === wallCol) return;
    if (preset.gridPositions.some((gp) => gp.x === x && gp.y === y && gp.generalId !== placingGenId)) return;
    setPreset((p) => {
      const rest = p.gridPositions.filter((gp) => gp.generalId !== placingGenId);
      return {
        ...p,
        gridPositions: [...rest, { generalId: placingGenId, x, y }],
      };
    });
  };

  const addTrigger = () => {
    if (preset.stratagemTriggers.length >= 3) return;
    setPreset((p) => ({
      ...p,
      stratagemTriggers: [
        ...p.stratagemTriggers,
        { condition: 'enemy_in_forest', stratagemId: 'fire' },
      ],
    }));
  };

  const updateTrigger = (idx: number, patch: Partial<StratagemTrigger>) => {
    setPreset((p) => {
      const next = [...p.stratagemTriggers];
      next[idx] = { ...next[idx], ...patch };
      return { ...p, stratagemTriggers: next };
    });
  };

  const removeTrigger = (idx: number) => {
    setPreset((p) => ({
      ...p,
      stratagemTriggers: p.stratagemTriggers.filter((_, i) => i !== idx),
    }));
  };

  const battleStratagems = STRATAGEMS.filter((s) => s.scope !== 'strategic');

  return (
    <div className="modal-overlay">
      <div className="modal-card wide">
        <div className="modal-header">
          <h3>自動防禦預案設定：{node.name}</h3>
          <button className="btn-mini" onClick={onClose}>
            關閉
          </button>
        </div>

        <div className="preset-grid">
          <div className="preset-col">
            <div className="section-label">1. 駐防武將順位（最多 3 隊；第 1 隊體力&lt;30% 自動切換）</div>
            <div className="scroll-list">
              {ownedGenerals.map((g) => {
                const idx = preset.generalIds.indexOf(g.id);
                return (
                  <label key={g.id} className="check-item">
                    <input
                      type="checkbox"
                      checked={idx >= 0}
                      onChange={() => toggleGeneral(g.id)}
                    />
                    <span>
                      {idx >= 0 ? `[第${idx + 1}順位] ` : ''}
                      {g.name} (Lv.{g.level} 武{g.stats.wu}/統{g.stats.tong}/智{g.stats.zhi} 體{g.stamina})
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="section-label">2. 單城調兵上限（防止單城耗光總兵力池）</div>
            <input
              type="number"
              min={5000}
              max={50000}
              step={5000}
              value={preset.maxTroops}
              onChange={(e) => setPreset({ ...preset, maxTroops: Number(e.target.value) })}
            />

            <div className="section-label">3. AI 作戰風格</div>
            <select
              value={preset.aiPolicy}
              onChange={(e) => setPreset({ ...preset, aiPolicy: e.target.value as AiPolicy })}
            >
              <option value="hold">死守城門（不主動離開防禦地形／城牆）</option>
              <option value="aggressive">主動出擊（優先接近敵軍輸出）</option>
              <option value="lure">誘敵深入（先後退拉扯再反打）</option>
              <option value="retreat_30">保全實力（守軍兵力低於 30% 自動撤退保兵）</option>
            </select>

            <div className="section-label">4. 單挑開關</div>
            <label className="check-item">
              <input
                type="checkbox"
                checked={preset.allowDuel}
                onChange={(e) => setPreset({ ...preset, allowDuel: e.target.checked })}
              />
              允許應戰（取消勾選則一律拒戰，僅扣 8 士氣）
            </label>
          </div>

          <div className="preset-col">
            <div className="section-label">5. 棋盤初始站位（點選武將後點選右方 {gridSize}×{gridSize} 守軍區域）</div>
            <div className="btn-wrap">
              {preset.generalIds.map((gid) => {
                const g = ownedGenerals.find((x) => x.id === gid);
                return (
                  <button
                    key={gid}
                    className={`btn-mini ${placingGenId === gid ? 'active' : ''}`}
                    onClick={() => setPlacingGenId(gid)}
                  >
                    擺放：{g?.name || gid}
                  </button>
                );
              })}
            </div>
            <div className="mini-grid">
              {Array.from({ length: gridSize }).map((_, y) =>
                Array.from({ length: gridSize }).map((__, x) => {
                  const placed = preset.gridPositions.find((gp) => gp.x === x && gp.y === y);
                  const gName = placed
                    ? ownedGenerals.find((g) => g.id === placed.generalId)?.name.slice(0, 1)
                    : '';
                  return (
                    <button
                      key={`${x}-${y}`}
                      className={`mini-cell ${isSiege && x === wallCol ? 'is-wall' : ''} ${placed ? 'has-gen' : ''}`}
                      onClick={() => setPosition(x, y)}
                      title={`(${x}, ${y})`}
                    >
                      {gName || (isSiege && x === wallCol ? '牆' : '')}
                    </button>
                  );
                })
              )}
            </div>

            <div className="section-label">6. 條件式計謀觸發（最多 3 條）</div>
            {preset.stratagemTriggers.map((tr, i) => (
              <div key={i} className="trigger-row">
                <span>IF</span>
                <select
                  value={tr.condition}
                  onChange={(e) =>
                    updateTrigger(i, { condition: e.target.value as StratagemTriggerCondition })
                  }
                >
                  {CONDITIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <span>THEN</span>
                <select
                  value={tr.stratagemId}
                  onChange={(e) => updateTrigger(i, { stratagemId: e.target.value })}
                >
                  {battleStratagems.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button className="btn-mini" onClick={() => removeTrigger(i)}>
                  ✕
                </button>
              </div>
            ))}
            {preset.stratagemTriggers.length < 3 && (
              <button className="btn-secondary" onClick={addTrigger}>
                ＋ 新增條件觸發
              </button>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              onSave(node.id, preset);
              onClose();
            }}
          >
            儲存駐防預案
          </button>
        </div>
      </div>
    </div>
  );
};
