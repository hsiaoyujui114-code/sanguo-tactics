// 第二十一輪：第一次進遊戲自動跳的新手介紹。白話分步、可跳過（記住）、
// 大廳可重看；最後一步給一鍵新手設定／快速遊玩打 AI／快速體驗入口。
import React, { useState } from 'react';
import { BEGINNER_PRESET, DIFFICULTY_GUIDE, ONBOARDING_STEPS } from '../utils/onboarding';

interface OnboardingModalProps {
  /** 關閉（跳過或看完都算看過，呼叫端負責記住） */
  onClose: () => void;
  /** 一鍵新手設定：簡單 AI＋我軍等級追上最高，並進選勢力畫面 */
  onApplyBeginner: () => void;
  /** 快速對戰先打 AI */
  onQuickPlay: () => void;
  /** 快速體驗跳關（回大廳歡迎畫面選戰役） */
  onQuickExperience: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  onClose,
  onApplyBeginner,
  onQuickPlay,
  onQuickExperience,
}) => {
  const [step, setStep] = useState(0);
  const current = ONBOARDING_STEPS[step];
  const isLast = step === ONBOARDING_STEPS.length - 1;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card wide onboarding-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>🌱 新手介紹：如何玩（{step + 1} / {ONBOARDING_STEPS.length}）</h3>
          <button className="btn-mini" onClick={onClose} title="跳過介紹，之後不會再自動跳出；大廳按「🌱 新手介紹」可重看">
            跳過介紹 ✕
          </button>
        </div>
        <div className="onboarding-dots" aria-hidden="true">
          {ONBOARDING_STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              className={`onboarding-dot ${i === step ? 'active' : ''}`}
              onClick={() => setStep(i)}
              title={s.title}
            >
              {s.icon}
            </button>
          ))}
        </div>
        <div className="sub-box onboarding-step">
          <h3>{current.icon} {current.title}</h3>
          <p>{current.body}</p>
          <p className="onboarding-tip">💡 {current.tip}</p>
        </div>
        {isLast && (
          <div className="sub-box">
            <h4>難度差在哪裡？</h4>
            {DIFFICULTY_GUIDE.map((d) => (
              <p key={d.id} className="hint-text"><strong>{d.name}：</strong>{d.desc}</p>
            ))}
          </div>
        )}
        <div className="btn-wrap" style={{ marginTop: 10 }}>
          <button className="btn-secondary btn-sm" disabled={step === 0} onClick={() => setStep(step - 1)}>
            ← 上一步
          </button>
          {!isLast ? (
            <button className="btn-primary btn-sm" onClick={() => setStep(step + 1)}>
              下一步 →
            </button>
          ) : (
            <>
              <button className="btn-primary btn-sm" onClick={onApplyBeginner}>
                🌱 一鍵新手設定開始（{BEGINNER_PRESET.label}）
              </button>
              <button className="btn-warning btn-sm" onClick={onQuickPlay}>
                ⚡ 快速對戰先打 AI
              </button>
              <button className="btn-secondary btn-sm" onClick={onQuickExperience}>
                ⚡ 名戰役跳關打歷史戰役
              </button>
              <button className="btn-secondary btn-sm" onClick={onClose}>
                我自己逛逛
              </button>
            </>
          )}
        </div>
        <div className="hint-text" style={{ marginTop: 8 }}>
          跳過或看完之後不會再自動跳出，老玩家不會被擋；想重看在大廳按「🌱 新手介紹」，完整細節按「❓ 怎麼玩」。
        </div>
      </div>
    </div>
  );
};
