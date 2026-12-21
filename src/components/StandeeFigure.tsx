import React from 'react';
import { FACTION_META } from '../data/maps';
import type { FactionId, UnitCategory } from '../types/game';

/**
 * 第十六輪 2.5D 立體人物（自己畫的 SVG 等角站立人物）：
 * 有影子、袍服立體面、依勢力顏色／兵種武器／武將區分，待機律動、移動朝向翻面。
 * 誠實標示：這是 2.5D 立體人物造型，不是可旋轉的真 3D 模型；純 SVG 手機效能好。
 */
export const StandeeFigure: React.FC<{
  generalId: string;
  name: string;
  faction: FactionId;
  category?: UnitCategory;
  size?: number;
  facing?: 'left' | 'right';
  idle?: boolean;
}> = ({ generalId, name, faction, category = 'infantry', size = 44, facing = 'right', idle = true }) => {
  const meta = FACTION_META[faction] || FACTION_META.neutral;
  const hash = [...generalId].reduce((s, c) => s + c.charCodeAt(0), 0);
  const plume = ['#dc2626', '#f59e0b', '#38bdf8', '#a78bfa', '#34d399'][hash % 5];
  const skin = ['#f2c79b', '#e8b088', '#d99a6c'][hash % 3];
  const flip = facing === 'left' ? -1 : 1;
  return (
    <svg
      width={size}
      height={size * 1.25}
      viewBox="0 0 48 60"
      className={`standee-figure ${idle ? 'standee-idle' : ''}`}
      role="img"
      aria-label={`${name}（2.5D 立體人物）`}
      style={{ transform: `scaleX(${flip})` }}
    >
      {/* 地面影子（等角橢圓） */}
      <ellipse cx="24" cy="55" rx="14" ry="4" fill="rgba(0,0,0,0.35)" />
      {/* 腿與靴 */}
      <path d="M19 44 L17 54 L22 54 L23 46 Z" fill="#3f3428" />
      <path d="M29 44 L31 54 L26 54 L25 46 Z" fill="#33291f" />
      {/* 袍服立體面：左亮右暗 */}
      <path d="M24 20 L14 46 L24 49 Z" fill={meta.color} />
      <path d="M24 20 L34 46 L24 49 Z" fill={meta.bg} stroke={meta.border} strokeWidth="0.8" />
      <path d="M14 46 L24 49 L34 46 L33 42 L24 45 L15 42 Z" fill="rgba(0,0,0,0.25)" />
      {/* 腰帶 */}
      <rect x="17" y="34" width="14" height="3.5" rx="1" fill="#b45309" />
      <rect x="22.5" y="34" width="3" height="3.5" fill="#fbbf24" />
      {/* 手臂 */}
      <path d="M16 24 L10 36 L14 38 L19 28 Z" fill={meta.bg} stroke={meta.border} strokeWidth="0.7" />
      <path d="M32 24 L38 34 L34 37 L29 28 Z" fill={meta.color} />
      <circle cx="11" cy="37" r="2.4" fill={skin} />
      <circle cx="37" cy="36" r="2.4" fill={skin} />
      {/* 武器依兵種 */}
      {category === 'cavalry' && (
        <g stroke="#d6c7a8" strokeWidth="2"><line x1="37" y1="36" x2="45" y2="12" /><polygon points="45,6 42,14 48,14" fill="#e5e7eb" stroke="none" /></g>
      )}
      {category === 'archer' && (
        <g fill="none" stroke="#8b5a2b" strokeWidth="2"><path d="M40 18 Q47 30 40 44" /><line x1="40" y1="18" x2="40" y2="44" stroke="#e5e7eb" strokeWidth="1" /></g>
      )}
      {category === 'navy' && (
        <g><line x1="38" y1="38" x2="38" y2="10" stroke="#8b5a2b" strokeWidth="2" /><polygon points="38,10 47,16 38,22" fill="#f8fafc" stroke="#94a3b8" /></g>
      )}
      {category === 'siege' && (
        <g><rect x="36" y="30" width="10" height="8" rx="2" fill="#78716c" stroke="#44403c" /><circle cx="39" cy="40" r="2.5" fill="#44403c" /><circle cx="44" cy="40" r="2.5" fill="#44403c" /></g>
      )}
      {category === 'supply' && (
        <g><rect x="35" y="28" width="10" height="9" rx="1.5" fill="#a16207" stroke="#713f12" /><line x1="35" y1="32" x2="45" y2="32" stroke="#713f12" /></g>
      )}
      {(category === 'infantry') && (
        <g stroke="#e5e7eb" strokeWidth="2.2"><line x1="37" y1="36" x2="44" y2="20" /><line x1="40" y1="30" x2="45" y2="33" stroke="#b45309" /></g>
      )}
      {/* 頭 */}
      <circle cx="24" cy="14" r="8" fill={skin} stroke="rgba(0,0,0,0.25)" />
      {/* 頭盔／髮髻依武將區分 */}
      {hash % 3 === 0 ? (
        <g><path d="M15 13 Q24 2 33 13 L33 15 L15 15 Z" fill="#6b7280" stroke="#374151" /><path d="M24 4 Q28 -2 34 1" fill="none" stroke={plume} strokeWidth="3" strokeLinecap="round" /></g>
      ) : hash % 3 === 1 ? (
        <g><path d="M16 12 Q24 4 32 12 L32 10 Q24 5 16 10 Z" fill="#1f2937" /><circle cx="24" cy="5" r="3" fill="#1f2937" /><rect x="22" y="7" width="4" height="2" fill={plume} /></g>
      ) : (
        <g><path d="M15 14 Q16 4 24 4 Q32 4 33 14 L30 11 Q24 8 18 11 Z" fill="#374151" /><rect x="15" y="12" width="18" height="2.5" fill={plume} /></g>
      )}
      {/* 眼睛 */}
      <circle cx="21" cy="15" r="1" fill="#1f2937" />
      <circle cx="27" cy="15" r="1" fill="#1f2937" />
      <path d="M22 18.5 Q24 20 26 18.5" fill="none" stroke="#9a3412" strokeWidth="1" />
    </svg>
  );
};
