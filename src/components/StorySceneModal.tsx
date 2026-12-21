import React, { useMemo, useState } from 'react';
import type { StoryChapter, StoryChoice } from '../data/round11';
import { GENERAL_SEEDS } from '../data/generals';
import { GeneralAvatar } from './GeneralAvatar';
import { StandeeFigure } from './StandeeFigure';

/**
 * 第十六輪劇情場景呈現（自己畫的等角宮殿／營帳場景，不抄任何圖片）：
 * 紅地毯、案桌龍椅、柱子燈籠、人物 2.5D 站位，底部對話框頭像＋名字＋台詞，
 * 點對話框推進；台詞播完出現選擇。這是呈現升級，沿用現有 7 章內容，不做分部章節。
 */
export const StorySceneModal: React.FC<{
  chapter: StoryChapter;
  onChoice: (choice: StoryChoice) => void;
}> = ({ chapter, onChoice }) => {
  const [lineIdx, setLineIdx] = useState(-1); // -1 = intro
  const speakers = useMemo(() => [...new Set(chapter.lines.map((l) => l.speaker))], [chapter]);
  const current = lineIdx >= 0 ? chapter.lines[lineIdx] : null;
  const done = lineIdx >= chapter.lines.length;
  const seedOf = (name: string) => GENERAL_SEEDS.find((g) => g.name === name);
  const advance = () => { if (!done) setLineIdx((i) => i + 1); };

  return (
    <div className="modal-overlay">
      <div className="modal-card wide story-scene-card">
        <div className="modal-header">
          <h3>📖 劇情模式：{chapter.title}</h3>
          <span className="hint-text">{done ? '做一個選擇' : '點對話框推進劇情'}</span>
        </div>

        {/* 等角宮殿場景 */}
        <div className="story-stage" aria-label="劇情場景（等角宮殿）">
          <svg className="story-stage-bg" viewBox="0 0 640 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <rect width="640" height="300" fill="#2a2118" />
            {/* 後牆與屏風 */}
            <rect x="60" y="18" width="520" height="130" fill="#4a3826" stroke="#c9a25e" strokeWidth="2" />
            <rect x="250" y="30" width="140" height="105" fill="#5b4630" stroke="#e2b96f" />
            <text x="320" y="92" textAnchor="middle" fontSize="34" fill="#e2b96f" fontWeight="bold">漢</text>
            {/* 柱子與燈籠 */}
            {[90, 180, 460, 550].map((x) => (
              <g key={x}>
                <rect x={x - 9} y="18" width="18" height="150" fill="#7f1d1d" stroke="#450a0a" />
                <ellipse cx={x} cy="52" rx="13" ry="16" fill="#dc2626" stroke="#fbbf24" />
                <line x1={x} y1="68" x2={x} y2="82" stroke="#fbbf24" strokeWidth="2" />
              </g>
            ))}
            {/* 等角地板 */}
            <polygon points="40,168 600,168 640,300 0,300" fill="#6b5636" />
            {[0, 1, 2, 3].map((i) => (
              <line key={i} x1={40 - i * 10} y1={168 + i * 33} x2={600 + i * 10} y2={168 + i * 33} stroke="rgba(0,0,0,0.25)" strokeWidth="2" />
            ))}
            {/* 紅地毯 */}
            <polygon points="275,168 365,168 410,300 230,300" fill="#991b1b" stroke="#fbbf24" strokeWidth="2" />
            <polygon points="292,168 348,168 382,300 258,300" fill="#b91c1c" />
            {/* 案桌與龍椅 */}
            <g>
              <rect x="282" y="118" width="76" height="34" rx="4" fill="#78350f" stroke="#fbbf24" strokeWidth="2" />
              <path d="M296 118 Q320 92 344 118" fill="#92400e" stroke="#fbbf24" strokeWidth="2" />
              <circle cx="320" cy="104" r="7" fill="#fbbf24" />
              <rect x="262" y="150" width="116" height="14" rx="3" fill="#5b3a1e" stroke="#c9a25e" />
              <rect x="272" y="164" width="10" height="22" fill="#3f2d20" />
              <rect x="358" y="164" width="10" height="22" fill="#3f2d20" />
              <rect x="300" y="140" width="40" height="9" fill="#fef3c7" />
            </g>
            {/* 兩側小桌椅 */}
            {[150, 470].map((x) => (
              <g key={x}>
                <rect x={x} y="196" width="52" height="10" rx="2" fill="#5b3a1e" stroke="#c9a25e" />
                <rect x={x + 6} y="206" width="8" height="18" fill="#3f2d20" />
                <rect x={x + 38} y="206" width="8" height="18" fill="#3f2d20" />
                <rect x={x + 18} y="186" width="16" height="10" fill="#fef3c7" />
              </g>
            ))}
          </svg>

          {/* 人物站位：說話者站地毯中央放大，其餘站兩側 */}
          <div className="story-actors">
            {speakers.map((name, i) => {
              const seed = seedOf(name);
              const speaking = current?.speaker === name;
              const pos = speaking
                ? { left: '50%', bottom: '6%', transform: 'translateX(-50%) scale(1.25)', zIndex: 3 }
                : { left: `${18 + i * 26}%`, bottom: '16%', transform: 'translateX(-50%) scale(0.92)', zIndex: 2, opacity: current ? 0.75 : 1 };
              return (
                <div key={name} className="story-actor" style={pos as React.CSSProperties}>
                  <StandeeFigure
                    generalId={seed?.id || name}
                    name={name}
                    faction={seed?.faction || 'qun'}
                    size={speaking ? 74 : 60}
                    facing={i % 2 === 0 ? 'right' : 'left'}
                  />
                  <div className={`story-actor-name ${speaking ? 'speaking' : ''}`}>{name}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 底部對話框：頭像＋名字＋台詞，點了推進 */}
        {!done ? (
          <button type="button" className="story-dialogue" onClick={advance} aria-label="點了推進劇情">
            {current && seedOf(current.speaker) ? (
              <GeneralAvatar
                generalId={seedOf(current.speaker)!.id}
                name={current.speaker}
                faction={seedOf(current.speaker)!.faction}
                primaryStat={seedOf(current.speaker)!.primaryStat}
                size={54}
              />
            ) : (
              <span className="story-dialogue-seal">漢</span>
            )}
            <span className="story-dialogue-body">
              <strong>{current ? current.speaker : chapter.title}</strong>
              <span>{current ? current.text : chapter.intro}</span>
              <small>▼ 點這裡繼續（{Math.max(0, lineIdx + 1)}/{chapter.lines.length}）</small>
            </span>
          </button>
        ) : (
          <div className="story-choices">
            <div className="section-label">做一個選擇（影響金幣／糧食／名聲／士氣）</div>
            <div className="btn-wrap">
              {chapter.choices.map((choice) => (
                <button key={choice.id} className="btn-secondary" title={choice.desc} onClick={() => onChoice(choice)}>
                  {choice.label}（{choice.desc}）
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
