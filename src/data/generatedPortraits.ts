// 第十一輪補圖：18 位武將找不到自由授權歷史圖像，改用本遊戲自己程式繪製的頭像。
// 全部是本地 SVG（data URL），風格一致：勢力配色背景＋人物剪影＋依身分分的
// 盔甲／帥冠／文士帽羽扇／官帽／機關齒輪／南蠻羽飾藤甲＋姓名牌。
// 不使用任何遊戲美術、電影劇照或網路圖片，離線也能顯示。
// 顯示優先順序在 GeneralAvatar：真實歷史畫像（portraitImages.ts）→ 本檔繪製頭像 → 原 SVG 備用。

export const GENERATED_PORTRAIT_NOTE = '本遊戲繪製頭像（無自由授權歷史圖像）';

type FactionKey = 'wei' | 'shu' | 'wu' | 'qun' | 'nanman';
type Headgear = 'helm' | 'commander' | 'scholar' | 'official' | 'inventor' | 'flame' | 'feather' | 'rattan';
type Prop = 'spear' | 'book' | 'fan' | 'shield' | 'seal' | 'gear' | 'flag' | 'bow' | 'trident' | 'fire' | 'vine' | 'none';
type Beard = 'none' | 'short' | 'long' | 'white';

interface PortraitSpec {
  id: string;
  name: string;
  faction: FactionKey;
  headgear: Headgear;
  prop: Prop;
  beard: Beard;
  skin: string;
  /** 衣甲主色（與勢力底色同系、深淺不同，讓每位看得出差別） */
  robe: string;
  /** 頭飾／道具點綴色 */
  accent: string;
  female?: boolean;
}

const FACTION_BG: Record<FactionKey, { bg: string; bg2: string; ring: string; label: string }> = {
  wei: { bg: '#2563eb', bg2: '#172554', ring: '#93c5fd', label: '魏' },
  shu: { bg: '#16a34a', bg2: '#052e16', ring: '#86efac', label: '蜀' },
  wu: { bg: '#dc2626', bg2: '#450a0a', ring: '#fca5a5', label: '吳' },
  qun: { bg: '#b45309', bg2: '#451a03', ring: '#fcd34d', label: '群' },
  nanman: { bg: '#7c3aed', bg2: '#2e1065', ring: '#c4b5fd', label: '蠻' },
};

// id／姓名／勢力已核對 generals.ts，且 18 位都不在 portraitImages.ts 的 74 張真實圖裡。
const SPECS: PortraitSpec[] = [
  // 魏
  { id: 'lejin', name: '樂進', faction: 'wei', headgear: 'helm', prop: 'spear', beard: 'short', skin: '#e8b98a', robe: '#1e40af', accent: '#fbbf24' },
  { id: 'lidian', name: '李典', faction: 'wei', headgear: 'commander', prop: 'book', beard: 'none', skin: '#f6d3a8', robe: '#1d4ed8', accent: '#bfdbfe' },
  { id: 'chengyu', name: '程昱', faction: 'wei', headgear: 'scholar', prop: 'fan', beard: 'long', skin: '#f2c89b', robe: '#172554', accent: '#93c5fd' },
  { id: 'haozhao', name: '郝昭', faction: 'wei', headgear: 'helm', prop: 'shield', beard: 'short', skin: '#e0a878', robe: '#1e3a8a', accent: '#e2e8f0' },
  { id: 'manchong', name: '滿寵', faction: 'wei', headgear: 'official', prop: 'seal', beard: 'short', skin: '#f2c89b', robe: '#274690', accent: '#fbbf24' },
  // 蜀
  { id: 'huangyueying', name: '黃月英', faction: 'shu', headgear: 'inventor', prop: 'gear', beard: 'none', skin: '#f8dcc0', robe: '#166534', accent: '#fde68a', female: true },
  // 吳
  { id: 'lingtong', name: '凌統', faction: 'wu', headgear: 'helm', prop: 'spear', beard: 'none', skin: '#f6d3a8', robe: '#991b1b', accent: '#fecaca' },
  { id: 'xusheng', name: '徐盛', faction: 'wu', headgear: 'commander', prop: 'flag', beard: 'short', skin: '#e8b98a', robe: '#b91c1c', accent: '#fde68a' },
  { id: 'chengpu', name: '程普', faction: 'wu', headgear: 'commander', prop: 'spear', beard: 'white', skin: '#eec39c', robe: '#7f1d1d', accent: '#e2e8f0' },
  { id: 'handang', name: '韓當', faction: 'wu', headgear: 'helm', prop: 'bow', beard: 'white', skin: '#e0a878', robe: '#991b1b', accent: '#fbbf24' },
  { id: 'zhuhuan', name: '朱桓', faction: 'wu', headgear: 'commander', prop: 'shield', beard: 'short', skin: '#f2c89b', robe: '#a11c1c', accent: '#fecaca' },
  // 群雄
  { id: 'huaxiong', name: '華雄', faction: 'qun', headgear: 'helm', prop: 'spear', beard: 'long', skin: '#d99a68', robe: '#92400e', accent: '#f59e0b' },
  { id: 'gaoshun', name: '高順', faction: 'qun', headgear: 'helm', prop: 'flag', beard: 'short', skin: '#e8b98a', robe: '#78350f', accent: '#fcd34d' },
  { id: 'jiling', name: '紀靈', faction: 'qun', headgear: 'helm', prop: 'trident', beard: 'short', skin: '#eec39c', robe: '#a16207', accent: '#fef3c7' },
  { id: 'xuyou', name: '許攸', faction: 'qun', headgear: 'scholar', prop: 'fan', beard: 'long', skin: '#f6d3a8', robe: '#713f12', accent: '#fcd34d' },
  // 南蠻
  { id: 'zhurong', name: '祝融', faction: 'nanman', headgear: 'flame', prop: 'fire', beard: 'none', skin: '#eec39c', robe: '#6d28d9', accent: '#fb923c', female: true },
  { id: 'mengyou', name: '孟優', faction: 'nanman', headgear: 'feather', prop: 'spear', beard: 'short', skin: '#d99a68', robe: '#5b21b6', accent: '#a78bfa' },
  { id: 'wutugu', name: '兀突骨', faction: 'nanman', headgear: 'rattan', prop: 'vine', beard: 'long', skin: '#c98a5a', robe: '#4c1d95', accent: '#4ade80' },
];

function headgearSvg(spec: PortraitSpec): string {
  const a = spec.accent;
  switch (spec.headgear) {
    case 'helm': // 武將角盔
      return `<g fill="${a}"><path d="M38 44 Q60 16 82 44 L74 48 Q60 30 46 48 Z"/><path d="M38 46 Q26 28 32 18 Q40 30 44 42 Z"/><path d="M82 46 Q94 28 88 18 Q80 30 76 42 Z"/><circle cx="60" cy="26" r="4"/></g>`;
    case 'commander': // 統帥冠
      return `<g><rect x="40" y="30" width="40" height="11" rx="5" fill="${a}"/><circle cx="60" cy="25" r="5" fill="${a}"/><path d="M40 41 Q60 32 80 41 L80 46 Q60 38 40 46 Z" fill="#1f2937" opacity="0.55"/></g>`;
    case 'scholar': // 文士帽
      return `<g fill="#1f2937"><rect x="34" y="36" width="52" height="8" rx="3"/><rect x="47" y="22" width="26" height="16" rx="3"/></g><rect x="47" y="34" width="26" height="4" fill="${a}"/>`;
    case 'official': // 官帽
      return `<g fill="${a}"><rect x="42" y="28" width="36" height="10" rx="5"/><rect x="53" y="16" width="14" height="14" rx="3"/><path d="M42 33 Q30 30 28 22 Q38 24 44 29 Z"/><path d="M78 33 Q90 30 92 22 Q82 24 76 29 Z"/></g>`;
    case 'inventor': // 黃月英：髮髻＋齒輪髮簪
      return `<path d="M38 50 Q36 26 60 24 Q84 26 82 50 Q74 34 60 34 Q46 34 38 50 Z" fill="#292524"/><circle cx="60" cy="22" r="8" fill="#292524"/><g fill="${a}"><circle cx="80" cy="30" r="7"/><circle cx="80" cy="30" r="3" fill="#166534"/></g><path d="M72 36 L88 24" stroke="${a}" stroke-width="3" stroke-linecap="round"/>`;
    case 'flame': // 祝融：火焰羽飾
      return `<path d="M38 52 Q34 28 60 26 Q86 28 82 52 Q74 36 60 36 Q46 36 38 52 Z" fill="#292524"/><g fill="${a}"><path d="M60 6 Q68 18 60 28 Q52 18 60 6 Z"/><path d="M44 14 Q52 24 46 32 Q38 24 44 14 Z" opacity="0.85"/><path d="M76 14 Q82 24 74 32 Q68 24 76 14 Z" opacity="0.85"/></g>`;
    case 'feather': // 南蠻羽冠
      return `<g fill="${a}"><path d="M60 8 Q66 24 60 36 Q54 24 60 8 Z"/><path d="M44 14 Q52 28 48 38 Q40 28 44 14 Z" opacity="0.8"/><path d="M76 14 Q80 28 72 38 Q68 28 76 14 Z" opacity="0.8"/></g><path d="M40 44 Q60 34 80 44 L80 50 Q60 42 40 50 Z" fill="#292524"/>`;
    case 'rattan': // 兀突骨：藤編頭環
      return `<path d="M38 46 Q60 30 82 46 L82 54 Q60 42 38 54 Z" fill="#365314"/><path d="M42 44 Q60 34 78 44" stroke="${a}" stroke-width="3" fill="none"/><circle cx="60" cy="36" r="4" fill="${a}"/>`;
  }
}

function propSvg(spec: PortraitSpec): string {
  const a = spec.accent;
  switch (spec.prop) {
    case 'spear':
      return `<g stroke="#d6d3d1" stroke-width="4" stroke-linecap="round"><path d="M100 108 L100 34"/></g><path d="M100 16 L107 36 L93 36 Z" fill="${a}"/>`;
    case 'trident': // 紀靈三尖兩刃刀
      return `<path d="M100 110 L100 40" stroke="#d6d3d1" stroke-width="4" stroke-linecap="round"/><g fill="${a}"><path d="M100 14 L106 40 L94 40 Z"/><path d="M88 24 L94 42 L84 42 Z"/><path d="M112 24 L116 42 L106 42 Z"/></g>`;
    case 'bow':
      return `<path d="M96 24 Q116 62 96 102" stroke="${a}" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M96 24 L96 102" stroke="#e7e5e4" stroke-width="2"/>`;
    case 'shield': // 郝昭／朱桓守城盾
      return `<path d="M92 52 L112 46 L112 78 Q112 96 102 104 Q92 96 92 78 Z" fill="${a}" opacity="0.92"/><path d="M97 56 L107 53 L107 78 Q107 90 102 96 Q97 90 97 78 Z" fill="#1f2937" opacity="0.35"/>`;
    case 'flag':
      return `<path d="M100 110 L100 22" stroke="#d6d3d1" stroke-width="4" stroke-linecap="round"/><path d="M100 24 L120 32 L100 44 Z" fill="${a}"/>`;
    case 'fan': // 羽扇
      return `<g fill="#f8fafc"><path d="M96 96 Q82 70 88 48 Q98 66 100 92 Z"/><path d="M100 96 Q96 64 104 44 Q110 68 104 94 Z"/><path d="M104 96 Q108 68 118 52 Q120 78 108 96 Z"/></g><path d="M100 96 L100 110" stroke="${a}" stroke-width="4" stroke-linecap="round"/>`;
    case 'book':
      return `<g><path d="M88 78 Q97 72 104 78 L104 100 Q97 94 88 100 Z" fill="#f8fafc"/><path d="M120 78 Q111 72 104 78 L104 100 Q111 94 120 100 Z" fill="#e2e8f0"/><path d="M104 78 L104 100" stroke="${a}" stroke-width="2"/></g>`;
    case 'seal': // 滿寵官印
      return `<g><rect x="92" y="80" width="24" height="24" rx="3" fill="#b91c1c"/><rect x="98" y="72" width="12" height="9" rx="2" fill="${a}"/><text x="104" y="98" text-anchor="middle" font-size="13" font-weight="bold" fill="#fff">印</text></g>`;
    case 'gear': // 黃月英機關齒輪
      return `<g fill="${a}"><circle cx="102" cy="86" r="14"/><circle cx="102" cy="86" r="6" fill="#052e16"/></g><g fill="${a}"><rect x="99" y="66" width="6" height="10"/><rect x="99" y="96" width="6" height="10"/><rect x="82" y="83" width="10" height="6"/><rect x="112" y="83" width="10" height="6"/></g>`;
    case 'fire': // 祝融火神火焰
      return `<path d="M104 58 Q118 78 110 96 Q104 108 96 98 Q86 84 96 68 Q98 80 104 84 Q102 70 104 58 Z" fill="${a}"/><path d="M104 80 Q112 90 106 100 Q100 104 97 96 Q95 87 104 80 Z" fill="#fde68a"/>`;
    case 'vine': // 兀突骨藤甲紋
      return `<path d="M88 108 Q104 84 92 60 Q108 82 116 58" stroke="${a}" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="94" cy="72" r="4" fill="${a}"/><circle cx="110" cy="88" r="4" fill="${a}"/>`;
    case 'none':
      return '';
  }
}

function beardSvg(spec: PortraitSpec): string {
  if (spec.beard === 'none') return '';
  const fill = spec.beard === 'white' ? '#e7e5e4' : '#3f2d20';
  if (spec.beard === 'short') {
    return `<path d="M46 66 Q60 84 74 66 Q72 78 60 79 Q48 78 46 66 Z" fill="${fill}"/>`;
  }
  return `<path d="M44 64 Q60 98 76 64 Q74 86 60 90 Q46 86 44 64 Z" fill="${fill}"/>`;
}

function buildPortraitSvg(spec: PortraitSpec): string {
  const f = FACTION_BG[spec.faction];
  const gid = `gp-${spec.id}`;
  const nameSize = spec.name.length >= 3 ? 17 : 20;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 120 120" role="img" aria-label="${spec.name}（${GENERATED_PORTRAIT_NOTE}）">`,
    `<title>${spec.name}（${GENERATED_PORTRAIT_NOTE}）</title>`,
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${f.bg}"/><stop offset="100%" stop-color="${f.bg2}"/></linearGradient></defs>`,
    `<rect width="120" height="120" fill="url(#${gid})"/>`,
    `<circle cx="60" cy="58" r="44" fill="none" stroke="${f.ring}" stroke-width="2" opacity="0.55"/>`,
    `<circle cx="60" cy="58" r="37" fill="#ffffff" opacity="0.08"/>`,
    // 勢力字（左上小標）
    `<circle cx="17" cy="17" r="11" fill="${f.bg2}" stroke="${f.ring}" stroke-width="1.5"/>`,
    `<text x="17" y="22" text-anchor="middle" font-size="12" font-weight="bold" fill="#fff" font-family="sans-serif">${f.label}</text>`,
    // 肩甲／衣袍剪影
    `<path d="M18 120 Q20 92 44 86 L76 86 Q100 92 102 120 Z" fill="${spec.robe}"/>`,
    `<path d="M44 86 L60 102 L76 86 L70 84 L60 94 L50 84 Z" fill="${spec.accent}" opacity="0.9"/>`,
    spec.headgear === 'rattan'
      ? `<path d="M28 104 Q60 92 92 104 M26 114 Q60 102 94 114" stroke="${spec.accent}" stroke-width="3" fill="none" opacity="0.75"/>`
      : `<path d="M30 106 Q60 96 90 106" stroke="${spec.accent}" stroke-width="2.5" fill="none" opacity="0.6"/>`,
    // 脖子與臉
    `<rect x="53" y="72" width="14" height="16" rx="5" fill="${spec.skin}"/>`,
    `<ellipse cx="60" cy="56" rx="21" ry="24" fill="${spec.skin}"/>`,
    beardSvg(spec),
    // 眉眼嘴（女將眉毛較柔、加腮紅）
    spec.female
      ? `<path d="M47 52 Q52 49 56 52 M64 52 Q68 49 73 52" stroke="#44403c" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="46" cy="64" r="4" fill="#f9a8d4" opacity="0.65"/><circle cx="74" cy="64" r="4" fill="#f9a8d4" opacity="0.65"/>`
      : `<path d="M46 50 L57 53 M74 50 L63 53" stroke="#292524" stroke-width="3" stroke-linecap="round"/>`,
    `<circle cx="52" cy="57" r="2.4" fill="#1f2937"/><circle cx="68" cy="57" r="2.4" fill="#1f2937"/>`,
    spec.beard === 'none'
      ? `<path d="M54 70 Q60 74 66 70" stroke="#9a3412" stroke-width="2.5" fill="none" stroke-linecap="round"/>`
      : '',
    headgearSvg(spec),
    propSvg(spec),
    // 姓名牌
    `<rect x="26" y="98" width="68" height="19" rx="5" fill="#000000" opacity="0.55"/>`,
    `<text x="60" y="112" text-anchor="middle" font-size="${nameSize}" font-weight="bold" fill="#ffffff" font-family="sans-serif" letter-spacing="2">${spec.name}</text>`,
    `<rect width="120" height="120" fill="none" stroke="${f.ring}" stroke-width="3"/>`,
    `</svg>`,
  ].join('');
}

/** 18 位無自由授權歷史圖像武將的繪製頭像（SVG data URL，key 為武將 id）。 */
export const GENERATED_PORTRAITS: Record<string, string> = Object.fromEntries(
  SPECS.map((spec) => [
    spec.id,
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildPortraitSvg(spec))}`,
  ]),
);

export const GENERATED_PORTRAIT_IDS: readonly string[] = SPECS.map((spec) => spec.id);

export function hasGeneratedPortrait(generalId: string): boolean {
  return !!GENERATED_PORTRAITS[generalId];
}
