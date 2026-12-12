// 第四輪：存檔／讀檔介面。3 個手動檔＋1 個自動檔（每回合結束自動存）。
import React from 'react';
import { SAVE_SLOTS, type SaveSlotInfo } from '../utils/saveGame';
import { FACTION_META } from '../data/maps';

interface Props {
  mode: 'save' | 'load';
  saves: SaveSlotInfo[];
  onSave: (slotId: string) => void;
  onLoad: (slotId: string) => void;
  onDelete: (slotId: string) => void;
  onClose: () => void;
}

export const SaveLoadModal: React.FC<Props> = ({ mode, saves, onSave, onLoad, onDelete, onClose }) => {
  const byId = new Map(saves.map((s) => [s.id, s]));
  const slots = [...SAVE_SLOTS, { id: 'autosave', label: '自動存檔（每回合結束）' }];
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{mode === 'save' ? '💾 存檔' : '📂 讀檔／繼續'}</h3>
          <button className="btn-mini" onClick={onClose}>
            關閉
          </button>
        </div>
        <div className="hint-text" style={{ marginBottom: 10 }}>
          存檔存在這台裝置的瀏覽器裡（localStorage），換裝置不會跟著走；自動存檔每回合結束時更新一次。
        </div>
        <div className="unit-list">
          {slots.map((slot) => {
            const info = byId.get(slot.id);
            return (
              <div key={slot.id} className="unit-row">
                <div>
                  <strong>{slot.label}</strong>
                  {info ? (
                    <div className="unit-stats">
                      {new Date(info.savedAt).toLocaleString('zh-TW')}｜
                      {info.mode === 'battle_royale' ? '大亂鬥' : '快速遊戲'} 第 {info.turn} 回合｜
                      {FACTION_META[info.faction]?.name}｜{info.cities} 城｜{info.gold} 金
                    </div>
                  ) : (
                    <div className="unit-stats">（空）</div>
                  )}
                </div>
                <div className="btn-wrap">
                  {mode === 'save' ? (
                    <button className="btn-primary btn-sm" onClick={() => onSave(slot.id)}>
                      存到這裡
                    </button>
                  ) : (
                    <button className="btn-primary btn-sm" disabled={!info} onClick={() => info && onLoad(slot.id)}>
                      讀取
                    </button>
                  )}
                  {info && (
                    <button className="btn-mini" onClick={() => onDelete(slot.id)}>
                      刪除
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
