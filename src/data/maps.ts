import { CityTier, DefensePreset, FactionId, MapNode, NodeType, QuickMapPreset } from '../types/game';

function tierStats(tier: CityTier) {
  if (tier === 'famous') {
    return { taxGold: 650, taxFood: 650, gateHp: 50000, wallHp: 100000 };
  }
  if (tier === 'capital') {
    return { taxGold: 500, taxFood: 500, gateHp: 40000, wallHp: 80000 };
  }
  if (tier === 'medium') {
    return { taxGold: 300, taxFood: 300, gateHp: 20000, wallHp: 40000 };
  }
  return { taxGold: 150, taxFood: 150, gateHp: 10000, wallHp: 20000 };
}

// 按 tier 區分的混合守軍（只用現有兵種 id）：small 民兵＋短弓；medium 加長槍兵；
// capital／famous 再加精銳步兵（重甲槍盾）與精銳弓兵（強弩兵），兵力隨 tier 遞增。
// 中立與非中立城皆按 tier 給，不再全都一樣。defensePreset 維持空的。
function garrisonForTier(tier: CityTier): Record<string, number> {
  if (tier === 'famous') {
    return { t1_militia: 22000, t1_short_bow: 12000, t2_heavy_spear: 10000, t2_crossbow: 8000 };
  }
  if (tier === 'capital') {
    return { t1_militia: 18000, t1_short_bow: 9000, t2_heavy_spear: 8000, t2_crossbow: 5000 };
  }
  if (tier === 'medium') {
    return { t1_militia: 12000, t1_short_bow: 6000, t2_heavy_spear: 5000 };
  }
  return { t1_militia: 8000, t1_short_bow: 4000 };
}

function defaultDefensePreset(): DefensePreset {
  return {
    generalIds: [],
    maxTroops: 50000,
    gridPositions: [],
    aiPolicy: 'hold',
    stratagemTriggers: [],
    allowDuel: true,
  };
}

interface NodeSeed {
  id: string;
  name: string;
  type: NodeType;
  tier: CityTier;
  x: number;
  y: number;
  neighbors: string[];
  owner: FactionId;
  hasEmperor?: boolean;
  isCapitalTarget?: boolean;
  battlefieldTheme?: 'plain' | 'river' | 'mountain' | 'siege';
}

function buildNodes(seeds: NodeSeed[]): MapNode[] {
  return seeds.map((s) => {
    const ts = tierStats(s.tier);
    const baseGarrison: Record<string, number> = garrisonForTier(s.tier);
    return {
      id: s.id,
      name: s.name,
      type: s.type,
      tier: s.tier,
      x: s.x,
      y: s.y,
      neighbors: s.neighbors,
      owner: s.owner,
      taxGold: ts.taxGold,
      taxFood: ts.taxFood,
      gateHp: ts.gateHp,
      maxGateHp: ts.gateHp,
      wallHp: ts.wallHp,
      maxWallHp: ts.wallHp,
      hasEmperor: s.hasEmperor,
      isCapitalTarget: s.isCapitalTarget,
      battlefieldTheme: s.battlefieldTheme || (s.type === 'ferry' ? 'river' : s.type === 'pass' ? 'mountain' : 'plain'),
      garrisonTroops: baseGarrison,
      defensePreset: defaultDefensePreset(),
    };
  });
}

// 標準三足鼎立圖 (14 城 + 3 關隘 + 2 渡口）
const STANDARD_3K_SEEDS: NodeSeed[] = [
  { id: 'xuchang', name: '許昌', type: 'city', tier: 'capital', x: 520, y: 120, neighbors: ['luoyang', 'hulao', 'runan', 'ye'], owner: 'wei' },
  { id: 'ye', name: '鄴城', type: 'city', tier: 'medium', x: 640, y: 70, neighbors: ['xuchang', 'guandu'], owner: 'wei' },
  { id: 'guandu', name: '官渡渡口', type: 'ferry', tier: 'small', x: 740, y: 165, neighbors: ['ye', 'runan', 'hefei'], owner: 'wei', battlefieldTheme: 'river' },
  { id: 'hulao', name: '虎牢關', type: 'pass', tier: 'small', x: 430, y: 180, neighbors: ['xuchang', 'luoyang', 'wancheng'], owner: 'wei', battlefieldTheme: 'mountain' },
  { id: 'luoyang', name: '洛陽', type: 'city', tier: 'famous', x: 350, y: 110, neighbors: ['xuchang', 'hulao', 'tongguan', 'wancheng'], owner: 'neutral', hasEmperor: true, isCapitalTarget: true },
  { id: 'tongguan', name: '潼關', type: 'pass', tier: 'small', x: 210, y: 150, neighbors: ['luoyang', 'changan', 'hanzhong'], owner: 'neutral', battlefieldTheme: 'mountain' },
  { id: 'changan', name: '長安', type: 'city', tier: 'famous', x: 110, y: 130, neighbors: ['tongguan', 'hanzhong'], owner: 'neutral', isCapitalTarget: true },
  { id: 'hanzhong', name: '漢中', type: 'city', tier: 'medium', x: 160, y: 310, neighbors: ['changan', 'tongguan', 'jiange', 'xiangyang'], owner: 'shu' },
  { id: 'jiange', name: '劍閣', type: 'pass', tier: 'small', x: 120, y: 420, neighbors: ['hanzhong', 'chengdu'], owner: 'shu', battlefieldTheme: 'mountain' },
  { id: 'chengdu', name: '成都', type: 'city', tier: 'capital', x: 180, y: 520, neighbors: ['jiange', 'jiangzhou'], owner: 'shu' },
  { id: 'jiangzhou', name: '江州', type: 'city', tier: 'small', x: 320, y: 490, neighbors: ['chengdu', 'jiangling'], owner: 'shu' },
  { id: 'wancheng', name: '宛城', type: 'city', tier: 'small', x: 420, y: 270, neighbors: ['hulao', 'luoyang', 'runan', 'xiangyang'], owner: 'neutral' },
  { id: 'runan', name: '汝南', type: 'city', tier: 'small', x: 610, y: 250, neighbors: ['xuchang', 'guandu', 'wancheng', 'hefei', 'chibi'], owner: 'neutral' },
  { id: 'xiangyang', name: '襄陽', type: 'city', tier: 'medium', x: 370, y: 370, neighbors: ['hanzhong', 'wancheng', 'jiangling', 'chibi'], owner: 'neutral' },
  { id: 'jiangling', name: '江陵', type: 'city', tier: 'medium', x: 460, y: 470, neighbors: ['jiangzhou', 'xiangyang', 'chibi'], owner: 'neutral', battlefieldTheme: 'river' },
  { id: 'chibi', name: '赤壁渡口', type: 'ferry', tier: 'small', x: 600, y: 430, neighbors: ['runan', 'xiangyang', 'jiangling', 'chaisang', 'hefei'], owner: 'wu', battlefieldTheme: 'river' },
  { id: 'hefei', name: '合肥', type: 'city', tier: 'medium', x: 760, y: 300, neighbors: ['guandu', 'runan', 'chibi', 'jianye'], owner: 'wu' },
  { id: 'chaisang', name: '柴桑', type: 'city', tier: 'medium', x: 700, y: 490, neighbors: ['chibi', 'jianye'], owner: 'wu', battlefieldTheme: 'river' },
  { id: 'jianye', name: '建業', type: 'city', tier: 'capital', x: 870, y: 400, neighbors: ['hefei', 'chaisang'], owner: 'wu' },
];

// 江河水戰圖
const RIVER_NAVAL_SEEDS: NodeSeed[] = [
  { id: 'xuchang', name: '許昌', type: 'city', tier: 'capital', x: 500, y: 90, neighbors: ['guandu', 'xiangyang', 'hefei'], owner: 'wei' },
  { id: 'guandu', name: '官渡渡口', type: 'ferry', tier: 'small', x: 340, y: 150, neighbors: ['xuchang', 'luoyang', 'xiangyang'], owner: 'wei', battlefieldTheme: 'river' },
  { id: 'luoyang', name: '洛陽', type: 'city', tier: 'famous', x: 200, y: 110, neighbors: ['guandu', 'hanzhong'], owner: 'neutral', hasEmperor: true, isCapitalTarget: true },
  { id: 'hanzhong', name: '漢中', type: 'city', tier: 'medium', x: 130, y: 290, neighbors: ['luoyang', 'chengdu', 'yiling'], owner: 'shu' },
  { id: 'chengdu', name: '成都', type: 'city', tier: 'capital', x: 140, y: 480, neighbors: ['hanzhong', 'yiling'], owner: 'shu' },
  { id: 'yiling', name: '夷陵渡口', type: 'ferry', tier: 'small', x: 300, y: 410, neighbors: ['hanzhong', 'chengdu', 'xiangyang', 'jiangling'], owner: 'shu', battlefieldTheme: 'river' },
  { id: 'xiangyang', name: '襄陽', type: 'city', tier: 'medium', x: 430, y: 260, neighbors: ['xuchang', 'guandu', 'yiling', 'jiangling', 'chibi'], owner: 'neutral', battlefieldTheme: 'river' },
  { id: 'jiangling', name: '江陵', type: 'city', tier: 'medium', x: 450, y: 460, neighbors: ['yiling', 'xiangyang', 'chibi'], owner: 'neutral', battlefieldTheme: 'river' },
  { id: 'chibi', name: '赤壁渡口', type: 'ferry', tier: 'small', x: 610, y: 370, neighbors: ['xiangyang', 'jiangling', 'hefei', 'chaisang'], owner: 'neutral', battlefieldTheme: 'river' },
  { id: 'hefei', name: '合肥', type: 'city', tier: 'medium', x: 700, y: 200, neighbors: ['xuchang', 'chibi', 'jianye'], owner: 'wu', battlefieldTheme: 'river' },
  { id: 'chaisang', name: '柴桑', type: 'city', tier: 'medium', x: 730, y: 480, neighbors: ['chibi', 'jianye'], owner: 'wu', battlefieldTheme: 'river' },
  { id: 'jianye', name: '建業', type: 'city', tier: 'capital', x: 880, y: 340, neighbors: ['hefei', 'chaisang'], owner: 'wu', battlefieldTheme: 'river' },
];

// 山地關隘圖
const MOUNTAIN_PASS_SEEDS: NodeSeed[] = [
  { id: 'changan', name: '長安', type: 'city', tier: 'famous', x: 150, y: 120, neighbors: ['tongguan', 'yangping'], owner: 'neutral', isCapitalTarget: true, battlefieldTheme: 'mountain' },
  { id: 'tongguan', name: '潼關', type: 'pass', tier: 'small', x: 310, y: 120, neighbors: ['changan', 'hangu'], owner: 'neutral', battlefieldTheme: 'mountain' },
  { id: 'hangu', name: '函谷關', type: 'pass', tier: 'small', x: 460, y: 120, neighbors: ['tongguan', 'luoyang'], owner: 'wei', battlefieldTheme: 'mountain' },
  { id: 'luoyang', name: '洛陽', type: 'city', tier: 'famous', x: 610, y: 120, neighbors: ['hangu', 'hulao', 'xuchang'], owner: 'wei', hasEmperor: true, isCapitalTarget: true },
  { id: 'xuchang', name: '許昌', type: 'city', tier: 'capital', x: 790, y: 150, neighbors: ['luoyang', 'hulao', 'hefei'], owner: 'wei' },
  { id: 'hulao', name: '虎牢關', type: 'pass', tier: 'small', x: 610, y: 270, neighbors: ['luoyang', 'xuchang', 'xiangyang', 'hefei'], owner: 'neutral', battlefieldTheme: 'mountain' },
  { id: 'yangping', name: '陽平關', type: 'pass', tier: 'small', x: 150, y: 270, neighbors: ['changan', 'hanzhong'], owner: 'shu', battlefieldTheme: 'mountain' },
  { id: 'hanzhong', name: '漢中', type: 'city', tier: 'medium', x: 260, y: 360, neighbors: ['yangping', 'jiange', 'xiangyang'], owner: 'shu', battlefieldTheme: 'mountain' },
  { id: 'jiange', name: '劍閣', type: 'pass', tier: 'small', x: 150, y: 450, neighbors: ['hanzhong', 'chengdu'], owner: 'shu', battlefieldTheme: 'mountain' },
  { id: 'chengdu', name: '成都', type: 'city', tier: 'capital', x: 250, y: 540, neighbors: ['jiange', 'xiangyang'], owner: 'shu' },
  { id: 'xiangyang', name: '襄陽', type: 'city', tier: 'medium', x: 500, y: 410, neighbors: ['hulao', 'hanzhong', 'chengdu', 'chaisang'], owner: 'neutral', battlefieldTheme: 'mountain' },
  { id: 'hefei', name: '合肥', type: 'city', tier: 'medium', x: 800, y: 320, neighbors: ['xuchang', 'hulao', 'jianye'], owner: 'wu', battlefieldTheme: 'mountain' },
  { id: 'chaisang', name: '柴桑', type: 'city', tier: 'medium', x: 700, y: 500, neighbors: ['xiangyang', 'jianye'], owner: 'wu' },
  { id: 'jianye', name: '建業', type: 'city', tier: 'capital', x: 880, y: 450, neighbors: ['hefei', 'chaisang'], owner: 'wu' },
];

// 十三州完整大地圖 (含五大關隘：虎牢關、函谷關、劍閣、陽平關、潼關 + 五大名城：洛陽、長安、成都、建業、許昌)
const FULL_13_PROVINCES_SEEDS: NodeSeed[] = [
  { id: 'beiping', name: '北平(幽)', type: 'city', tier: 'medium', x: 810, y: 55, neighbors: ['ye', 'jinyang'], owner: 'qun' },
  { id: 'jinyang', name: '晉陽(并)', type: 'city', tier: 'medium', x: 540, y: 60, neighbors: ['beiping', 'ye', 'changan', 'luoyang'], owner: 'qun' },
  { id: 'liangzhou', name: '武威(涼)', type: 'city', tier: 'small', x: 90, y: 90, neighbors: ['changan', 'yangping'], owner: 'qun' },
  { id: 'ye', name: '鄴城(冀)', type: 'city', tier: 'medium', x: 700, y: 115, neighbors: ['beiping', 'jinyang', 'beihai', 'xuchang', 'hulao'], owner: 'wei' },
  { id: 'beihai', name: '北海(青)', type: 'city', tier: 'small', x: 880, y: 145, neighbors: ['ye', 'xiapi'], owner: 'wei' },
  { id: 'xiapi', name: '下邳(徐)', type: 'city', tier: 'medium', x: 840, y: 245, neighbors: ['beihai', 'xuchang', 'hefei'], owner: 'neutral' },
  { id: 'changan', name: '長安(雍)', type: 'city', tier: 'famous', x: 200, y: 170, neighbors: ['liangzhou', 'jinyang', 'tongguan', 'yangping'], owner: 'neutral', isCapitalTarget: true },
  { id: 'tongguan', name: '潼關', type: 'pass', tier: 'small', x: 310, y: 170, neighbors: ['changan', 'hangu'], owner: 'neutral', battlefieldTheme: 'mountain' },
  { id: 'hangu', name: '函谷關', type: 'pass', tier: 'small', x: 405, y: 170, neighbors: ['tongguan', 'luoyang'], owner: 'neutral', battlefieldTheme: 'mountain' },
  { id: 'luoyang', name: '洛陽(司)', type: 'city', tier: 'famous', x: 500, y: 170, neighbors: ['jinyang', 'hangu', 'hulao', 'wancheng'], owner: 'neutral', hasEmperor: true, isCapitalTarget: true },
  { id: 'hulao', name: '虎牢關', type: 'pass', tier: 'small', x: 600, y: 185, neighbors: ['ye', 'luoyang', 'xuchang'], owner: 'wei', battlefieldTheme: 'mountain' },
  { id: 'xuchang', name: '許昌(豫)', type: 'city', tier: 'capital', x: 690, y: 225, neighbors: ['ye', 'hulao', 'xiapi', 'wancheng', 'hefei'], owner: 'wei' },
  { id: 'wancheng', name: '宛城', type: 'city', tier: 'small', x: 520, y: 270, neighbors: ['luoyang', 'xuchang', 'xiangyang'], owner: 'neutral' },
  { id: 'yangping', name: '陽平關', type: 'pass', tier: 'small', x: 190, y: 275, neighbors: ['liangzhou', 'changan', 'hanzhong'], owner: 'shu', battlefieldTheme: 'mountain' },
  { id: 'hanzhong', name: '漢中', type: 'city', tier: 'medium', x: 260, y: 345, neighbors: ['yangping', 'jiange', 'xiangyang'], owner: 'shu' },
  { id: 'jiange', name: '劍閣', type: 'pass', tier: 'small', x: 170, y: 420, neighbors: ['hanzhong', 'chengdu'], owner: 'shu', battlefieldTheme: 'mountain' },
  { id: 'chengdu', name: '成都(益)', type: 'city', tier: 'capital', x: 175, y: 515, neighbors: ['jiange', 'nanzhong', 'jiangling'], owner: 'shu' },
  { id: 'nanzhong', name: '南中(交)', type: 'city', tier: 'small', x: 295, y: 555, neighbors: ['chengdu', 'changsha'], owner: 'neutral', battlefieldTheme: 'mountain' },
  { id: 'xiangyang', name: '襄陽(荊)', type: 'city', tier: 'medium', x: 480, y: 365, neighbors: ['wancheng', 'hanzhong', 'jiangling', 'chibi'], owner: 'neutral' },
  { id: 'jiangling', name: '江陵', type: 'city', tier: 'medium', x: 420, y: 465, neighbors: ['chengdu', 'xiangyang', 'changsha', 'chibi'], owner: 'neutral', battlefieldTheme: 'river' },
  { id: 'changsha', name: '長沙', type: 'city', tier: 'small', x: 560, y: 530, neighbors: ['nanzhong', 'jiangling', 'chaisang'], owner: 'neutral' },
  { id: 'chibi', name: '赤壁渡口', type: 'ferry', tier: 'small', x: 615, y: 410, neighbors: ['xiangyang', 'jiangling', 'hefei', 'chaisang'], owner: 'wu', battlefieldTheme: 'river' },
  { id: 'hefei', name: '合肥', type: 'city', tier: 'medium', x: 750, y: 325, neighbors: ['xiapi', 'xuchang', 'chibi', 'jianye'], owner: 'wu' },
  { id: 'chaisang', name: '柴桑', type: 'city', tier: 'medium', x: 720, y: 490, neighbors: ['changsha', 'chibi', 'jianye'], owner: 'wu', battlefieldTheme: 'river' },
  { id: 'jianye', name: '建業(揚)', type: 'city', tier: 'capital', x: 890, y: 405, neighbors: ['hefei', 'chaisang'], owner: 'wu' },
];

export function createMapNodes(preset: QuickMapPreset, isBattleRoyale = false, playerFaction: FactionId = 'wei'): MapNode[] {
  const seeds =
    preset === 'river_naval'
      ? RIVER_NAVAL_SEEDS
      : preset === 'mountain_pass'
      ? MOUNTAIN_PASS_SEEDS
      : preset === 'full_13_provinces'
      ? FULL_13_PROVINCES_SEEDS
      : STANDARD_3K_SEEDS;

  const nodes = buildNodes(seeds);
  if (isBattleRoyale) {
    // Give each active faction 1 starting city, rest neutral so players expand freely!
    const startMap: Partial<Record<Exclude<FactionId, 'neutral'>, string>> = {
      wei: nodes.find((n) => n.id === 'xuchang')?.id || nodes[0].id,
      shu: nodes.find((n) => n.id === 'chengdu')?.id || nodes[Math.floor(nodes.length / 3)].id,
      wu: nodes.find((n) => n.id === 'jianye')?.id || nodes[nodes.length - 1].id,
      qun: nodes.find((n) => n.id === 'beiping' || n.id === 'changan')?.id || nodes[1].id,
      // 南蠻：有南中據點的地圖用南中，否則開局後補一座南方中立城（見下方）
      nanman: nodes.find((n) => n.id === 'nanzhong')?.id,
    };
    const claimed = new Set(Object.values(startMap).filter((v): v is string => typeof v === 'string'));
    for (const node of nodes) {
      if (node.id === startMap.wei) node.owner = 'wei';
      else if (node.id === startMap.shu) node.owner = 'shu';
      else if (node.id === startMap.wu) node.owner = 'wu';
      else if (node.id === startMap.qun) node.owner = 'qun';
      else if (node.id === startMap.nanman) node.owner = 'nanman';
      else if (!claimed.has(node.id)) {
        node.owner = 'neutral';
        node.garrisonTroops = garrisonForTier(node.tier);
      }
    }
    // 南蠻在無南中據點的地圖：補一座最南方的中立城當起始城，否則南蠻開局零城、「最後存活者」會立刻判淘汰
    if (!nodes.some((n) => n.owner === 'nanman')) {
      const fallback =
        [...nodes]
          .filter((n) => n.owner === 'neutral' && n.type === 'city')
          .sort((a, b) => b.y - a.y)[0] || nodes.find((n) => n.owner === 'neutral');
      if (fallback) fallback.owner = 'nanman';
    }
    // Ensure player's starting city has a default defense preset ready to edit
    const pStart = nodes.find((n) => n.owner === playerFaction);
    if (pStart) {
      pStart.garrisonTroops = { t1_militia: 20000, t1_short_bow: 10000 };
    }
  }
  return nodes;
}

export const FACTION_META: Record<
  FactionId,
  { name: string; color: string; bg: string; border: string }
> = {
  wei: { name: '魏', color: '#60a5fa', bg: '#1e3a5f', border: '#3b82f6' },
  shu: { name: '蜀', color: '#4ade80', bg: '#14532d', border: '#22c55e' },
  wu: { name: '吳', color: '#f87171', bg: '#5c1919', border: '#ef4444' },
  qun: { name: '群', color: '#fbbf24', bg: '#573b0c', border: '#f59e0b' },
  nanman: { name: '南蠻', color: '#2e7d32', bg: '#1b4d24', border: '#2e7d32' }, // 首都／起始城：南中一帶
  neutral: { name: '中立', color: '#94a3b8', bg: '#334155', border: '#64748b' },
};
