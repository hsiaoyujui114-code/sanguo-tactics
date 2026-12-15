// 第十一輪：設定面板（字體大小／戰鬥速度／跳過動畫／自動戰鬥）。
// 文字寫給小學生看：每個選項都說清楚按下去會怎樣。
// 本元件只負責顯示與回報 onChange；存檔與套用由整合端呼叫
// saveUiSettings(next) + applyUiSettings(next)（見 utils/uiSettings.ts）。
import React from 'react';
import type { UiSettings } from '../utils/uiSettings';

interface SettingsPanelProps {
  settings: UiSettings;
  onChange: (next: UiSettings) => void;
  onClose: () => void;
}

const FONT_OPTIONS: { value: UiSettings['fontScale']; label: string; hint: string }[] = [
  { value: 0.9, label: '小一點', hint: '畫面可以放更多東西' },
  { value: 1, label: '剛剛好', hint: '原本的大小' },
  { value: 1.15, label: '大一點', hint: '看字比較輕鬆' },
  { value: 1.3, label: '很大', hint: '字最大，最好讀' },
];

const SPEED_OPTIONS: { value: UiSettings['battleSpeed']; label: string; hint: string }[] = [
  { value: 1, label: '正常速度', hint: '慢慢看清楚' },
  { value: 2, label: '快 2 倍', hint: '戰鬥快一點結束' },
  { value: 4, label: '快 4 倍', hint: '咻一下就打完' },
];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ settings, onChange, onClose }) => {
  const update = (patch: Partial<UiSettings>) => onChange({ ...settings, ...patch });

  return (
    <div className="modal-overlay settings-overlay" onClick={onClose}>
      <div
        className="modal-card settings-card"
        role="dialog"
        aria-modal="true"
        aria-label="遊戲設定"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>⚙️ 遊戲設定</h3>
          <button type="button" className="btn-ghost" onClick={onClose} aria-label="關閉設定">
            ✕
          </button>
        </div>

        <section className="settings-section" aria-label="字體大小">
          <h4>🔤 字體大小</h4>
          <p className="settings-hint">覺得字太小看不清楚，就選大一點。</p>
          <div className="settings-options">
            {FONT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={settings.fontScale === option.value ? 'settings-option selected' : 'settings-option'}
                aria-pressed={settings.fontScale === option.value}
                onClick={() => update({ fontScale: option.value })}
              >
                <span style={{ fontSize: `${Math.round(15 * option.value)}px` }}>{option.label}</span>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
          <p className="settings-preview" style={{ fontSize: `${Math.round(15 * settings.fontScale)}px` }}>
            預覽：關羽帶著大軍出發了！
          </p>
        </section>

        <section className="settings-section" aria-label="戰鬥速度">
          <h4>⚔️ 戰鬥速度</h4>
          <p className="settings-hint">打仗的動畫要多快？</p>
          <div className="settings-options">
            {SPEED_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={settings.battleSpeed === option.value ? 'settings-option selected' : 'settings-option'}
                aria-pressed={settings.battleSpeed === option.value}
                onClick={() => update({ battleSpeed: option.value })}
              >
                <span>{option.label}</span>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="settings-section" aria-label="跳過動畫">
          <h4>⏩ 跳過動畫</h4>
          <p className="settings-hint">打開之後，合擊、計謀這些特效就不播了，直接看結果。</p>
          <div className="settings-options">
            <button
              type="button"
              className={!settings.skipAnimations ? 'settings-option selected' : 'settings-option'}
              aria-pressed={!settings.skipAnimations}
              onClick={() => update({ skipAnimations: false })}
            >
              <span>看動畫</span>
              <small>特效照常播</small>
            </button>
            <button
              type="button"
              className={settings.skipAnimations ? 'settings-option selected' : 'settings-option'}
              aria-pressed={settings.skipAnimations}
              onClick={() => update({ skipAnimations: true })}
            >
              <span>跳過動畫</span>
              <small>直接看結果，最快</small>
            </button>
          </div>
        </section>

        <section className="settings-section" aria-label="自動戰鬥">
          <h4>🤖 自動戰鬥</h4>
          <p className="settings-hint">打仗的時候，要自己下命令，還是讓電腦幫你打？</p>
          <div className="settings-options">
            <button
              type="button"
              className={settings.autoBattle === 'manual' ? 'settings-option selected' : 'settings-option'}
              aria-pressed={settings.autoBattle === 'manual'}
              onClick={() => update({ autoBattle: 'manual' })}
            >
              <span>我自己打</span>
              <small>每一步自己決定</small>
            </button>
            <button
              type="button"
              className={settings.autoBattle === 'auto' ? 'settings-option selected' : 'settings-option'}
              aria-pressed={settings.autoBattle === 'auto'}
              onClick={() => update({ autoBattle: 'auto' })}
            >
              <span>電腦幫我打</span>
              <small>自動打完這一場</small>
            </button>
          </div>
        </section>

        <div className="modal-footer settings-footer">
          <span className="settings-hint">設定會自動存起來，下次打開還在。</span>
          <button type="button" className="btn-primary" onClick={onClose}>
            好了，關閉
          </button>
        </div>
      </div>
    </div>
  );
};
