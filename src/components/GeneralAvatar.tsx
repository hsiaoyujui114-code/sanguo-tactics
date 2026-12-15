// 第八輪：武將頭像——74 位用網路下載的歷史畫像（data URL 寫在 portraitImages.ts，來源授權見 SOURCES.md）。
// 第十一輪：18 位無自由授權歷史圖像者，改顯示本遊戲程式繪製頭像（generatedPortraits.ts，
// SVG data URL，title/aria 標示 GENERATED_PORTRAIT_NOTE）；繪製圖也載入失敗時，
// 才退回第五輪本地 SVG 風格化頭像備用，不會空白。
// 優先順序：真實 portraitImages → generated 繪製頭像 → 原 SVG fallback。
// 每位武將都有：勢力底色＋按主屬性分的頭飾（武＝角盔／統＝帥冠／智＝文士帽／政＝官帽／魅＝髮簪）
// ＋名字＋雜湊決定的鬍鬚／膚色深淺，92 位全部有頭像。尺寸固定（size px），不會亂跳。
import React, { useState } from 'react';
import { hasPortrait, portraitUrl } from '../data/portraits';
import { GENERATED_PORTRAITS, GENERATED_PORTRAIT_NOTE } from '../data/generatedPortraits';
import type { FactionId, GeneralStats } from '../types/game';

export const FACTION_AVATAR_COLORS: Record<string, { bg: string; bg2: string; accent: string }> = {
  wei: { bg: '#1d4ed8', bg2: '#172554', accent: '#93c5fd' },
  shu: { bg: '#15803d', bg2: '#052e16', accent: '#86efac' },
  wu: { bg: '#b91c1c', bg2: '#450a0a', accent: '#fca5a5' },
  qun: { bg: '#a16207', bg2: '#451a03', accent: '#fcd34d' },
  nanman: { bg: '#6d28d9', bg2: '#2e1065', accent: '#c4b5fd' },
  neutral: { bg: '#475569', bg2: '#0f172a', accent: '#cbd5e1' },
};

function hashOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

interface GeneralAvatarProps {
  generalId: string;
  name: string;
  faction: FactionId;
  primaryStat?: keyof GeneralStats;
  size?: number;
  title?: string;
}

export const GeneralAvatar: React.FC<GeneralAvatarProps> = ({
  generalId,
  name,
  faction,
  primaryStat = 'wu',
  size = 40,
  title,
}) => {
  const c = FACTION_AVATAR_COLORS[faction] || FACTION_AVATAR_COLORS.neutral;
  const h = hashOf(generalId);
  const beard = h % 3 === 0;
  const skin = ['#f2c89b', '#e8b98a', '#f6d3a8'][h % 3];
  const crest = ['#fbbf24', '#e2b96f', '#f87171'][h % 3];
  const firstChar = name.slice(0, 1);
  const secondChar = name.slice(1, 2);
  const [imgFailed, setImgFailed] = useState(false);
  const [generatedFailed, setGeneratedFailed] = useState(false);
  const imgStyle: React.CSSProperties = {
    flex: 'none',
    width: size,
    height: size,
    objectFit: 'cover',
    borderRadius: Math.max(4, Math.round(size * 0.16)),
    border: `2px solid ${c.accent}`,
    boxSizing: 'border-box',
    background: c.bg2,
  };
  // 1) 真實歷史畫像（74 位，既有顯示不變）
  if (hasPortrait(generalId) && !imgFailed) {
    return (
      <img
        className="gen-avatar gen-avatar-img"
        data-portrait-source="historical"
        src={portraitUrl(generalId)}
        alt={title || name}
        title={title || name}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setImgFailed(true)}
        style={imgStyle}
      />
    );
  }
  // 2) 本遊戲繪製頭像（18 位無自由授權歷史圖像者，標示來源）
  const generatedUrl = GENERATED_PORTRAITS[generalId];
  if (generatedUrl && !generatedFailed) {
    const generatedLabel = `${title || name}（${GENERATED_PORTRAIT_NOTE}）`;
    return (
      <img
        className="gen-avatar gen-avatar-img gen-avatar-generated"
        data-portrait-source="generated"
        src={generatedUrl}
        alt={generatedLabel}
        title={generatedLabel}
        aria-label={generatedLabel}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setGeneratedFailed(true)}
        style={imgStyle}
      />
    );
  }

  return (
    <svg
      className="gen-avatar"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title || name}
      style={{ flex: 'none' }}
    >
      <defs>
        <linearGradient id={`avbg-${generalId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c.bg} />
          <stop offset="100%" stopColor={c.bg2} />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" rx="10" fill={`url(#avbg-${generalId})`} />
      <rect x="0" y="0" width="64" height="64" rx="10" fill="none" stroke={c.accent} strokeWidth="2" />
      {/* 肩甲 */}
      <path d="M10 64 Q10 48 22 46 L42 46 Q54 48 54 64 Z" fill={c.accent} opacity="0.85" />
      {/* 臉 */}
      <circle cx="32" cy="30" r="13" fill={skin} />
      {/* 鬍鬚（雜湊決定，武將各有不同） */}
      {beard && <path d="M24 36 Q32 52 40 36 Q38 44 32 45 Q26 44 24 36 Z" fill="#3f2d20" />}
      {/* 眼睛 */}
      <circle cx="27" cy="29" r="1.8" fill="#1f2937" />
      <circle cx="37" cy="29" r="1.8" fill="#1f2937" />
      {/* 頭飾：按主屬性分 */}
      {primaryStat === 'wu' && (
        <g fill={crest}>
          <path d="M20 22 Q32 8 44 22 L40 24 Q32 14 24 24 Z" />
          <path d="M18 24 Q12 14 16 10 Q20 16 22 22 Z" />
          <path d="M46 24 Q52 14 48 10 Q44 16 42 22 Z" />
        </g>
      )}
      {primaryStat === 'tong' && (
        <g>
          <rect x="19" y="14" width="26" height="7" rx="3" fill={crest} />
          <circle cx="32" cy="12" r="3" fill={crest} />
        </g>
      )}
      {primaryStat === 'zhi' && (
        <g fill="#1f2937">
          <rect x="16" y="15" width="32" height="5" rx="2" />
          <rect x="24" y="8" width="16" height="8" rx="2" />
        </g>
      )}
      {primaryStat === 'zheng' && (
        <g fill={crest}>
          <rect x="20" y="12" width="24" height="6" rx="3" />
          <rect x="28" y="6" width="8" height="7" rx="2" />
        </g>
      )}
      {primaryStat === 'mei' && (
        <g>
          <circle cx="32" cy="13" r="4" fill="#f472b6" />
          <path d="M20 20 Q32 12 44 20 L44 23 Q32 16 20 23 Z" fill={crest} />
        </g>
      )}
      {/* 名字：姓大、名小，保證每位武將一眼認得出 */}
      <text x="32" y="60" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#fff">
        {firstChar}
        {secondChar}
      </text>
    </svg>
  );
};
