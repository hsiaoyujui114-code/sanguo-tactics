import { FactionId, General, GeneralStats } from '../types/game';
import { canLearnStratagem, getMaxStratagemSlots, STRATAGEMS } from './stratagems';

interface GeneralSeed {
  id: string;
  name: string;
  faction: Exclude<FactionId, 'neutral'>;
  primaryStat: keyof GeneralStats;
  stats: GeneralStats;
  isStarter?: boolean;
  priceTier: 'common' | 'elite' | 'legend';
  defaultStratagems?: string[];
}

const GENERAL_SEEDS: GeneralSeed[] = [
  // ===== 魏 Wei =====
  // Free starters: 曹洪、樂進、李典
  { id: 'caohong', name: '曹洪', faction: 'wei', primaryStat: 'wu', stats: { wu: 81, tong: 78, zhi: 58, zheng: 54, mei: 68 }, isStarter: true, priceTier: 'common' },
  { id: 'lejin', name: '樂進', faction: 'wei', primaryStat: 'wu', stats: { wu: 84, tong: 82, zhi: 60, zheng: 55, mei: 70 }, isStarter: true, priceTier: 'common' },
  { id: 'lidian', name: '李典', faction: 'wei', primaryStat: 'tong', stats: { wu: 77, tong: 80, zhi: 75, zheng: 70, mei: 74 }, isStarter: true, priceTier: 'common' },
  // Wei Legends & Elites
  { id: 'caocao', name: '曹操', faction: 'wei', primaryStat: 'tong', stats: { wu: 78, tong: 96, zhi: 92, zheng: 95, mei: 96 }, priceTier: 'legend', defaultStratagems: ['cut_supply', 'reverse_host', 'confuse', 'fire'] },
  { id: 'simayi', name: '司馬懿', faction: 'wei', primaryStat: 'zhi', stats: { wu: 66, tong: 94, zhi: 97, zheng: 92, mei: 84 }, priceTier: 'legend', defaultStratagems: ['borrow_path', 'confuse', 'false_report', 'empty_fort'] },
  { id: 'guojia', name: '郭嘉', faction: 'wei', primaryStat: 'zhi', stats: { wu: 38, tong: 74, zhi: 96, zheng: 85, mei: 88 }, priceTier: 'legend', defaultStratagems: ['confuse', 'ten_ambush', 'fire', 'sow_discord'] },
  { id: 'xunyu', name: '荀彧', faction: 'wei', primaryStat: 'zheng', stats: { wu: 42, tong: 70, zhi: 94, zheng: 98, mei: 92 }, priceTier: 'legend', defaultStratagems: ['false_report', 'drive_tiger', 'confuse', 'slow'] },
  { id: 'zhangliao', name: '張遼', faction: 'wei', primaryStat: 'tong', stats: { wu: 92, tong: 93, zhi: 78, zheng: 68, mei: 84 }, priceTier: 'legend', defaultStratagems: ['ambush', 'taunt'] },
  { id: 'xiahouyuan', name: '夏侯淵', faction: 'wei', primaryStat: 'wu', stats: { wu: 91, tong: 86, zhi: 64, zheng: 56, mei: 75 }, priceTier: 'elite', defaultStratagems: ['ambush', 'slow'] },
  { id: 'chengyu', name: '程昱', faction: 'wei', primaryStat: 'zhi', stats: { wu: 56, tong: 78, zhi: 90, zheng: 82, mei: 66 }, priceTier: 'elite', defaultStratagems: ['ten_ambush', 'ambush', 'fire'] },
  { id: 'haozhao', name: '郝昭', faction: 'wei', primaryStat: 'tong', stats: { wu: 80, tong: 89, zhi: 78, zheng: 72, mei: 76 }, priceTier: 'elite', defaultStratagems: ['slow', 'rockfall'] },
  { id: 'dengai', name: '鄧艾', faction: 'wei', primaryStat: 'tong', stats: { wu: 86, tong: 93, zhi: 92, zheng: 84, mei: 74 }, priceTier: 'legend', defaultStratagems: ['secret_chencang', 'rockfall', 'ambush', 'slow'] },
  { id: 'xuyou', name: '許攸', faction: 'wei', primaryStat: 'zhi', stats: { wu: 40, tong: 60, zhi: 86, zheng: 76, mei: 52 }, priceTier: 'common', defaultStratagems: ['cut_supply', 'sow_discord', 'fire'] },
  { id: 'zhanghe', name: '張郃', faction: 'wei', primaryStat: 'tong', stats: { wu: 89, tong: 89, zhi: 74, zheng: 65, mei: 76 }, priceTier: 'elite' },

  // ===== 蜀 Shu =====
  // Free starters: 周倉、麋竺、簡雍
  { id: 'zhoucang', name: '周倉', faction: 'shu', primaryStat: 'wu', stats: { wu: 83, tong: 72, zhi: 48, zheng: 40, mei: 66 }, isStarter: true, priceTier: 'common' },
  { id: 'mizhu', name: '麋竺', faction: 'shu', primaryStat: 'zheng', stats: { wu: 36, tong: 54, zhi: 72, zheng: 85, mei: 82 }, isStarter: true, priceTier: 'common' },
  { id: 'jianyong', name: '簡雍', faction: 'shu', primaryStat: 'mei', stats: { wu: 42, tong: 56, zhi: 74, zheng: 78, mei: 80 }, isStarter: true, priceTier: 'common' },
  // Shu Legends & Elites
  { id: 'liubei', name: '劉備', faction: 'shu', primaryStat: 'mei', stats: { wu: 76, tong: 84, zhi: 78, zheng: 82, mei: 99 }, priceTier: 'legend', defaultStratagems: ['reverse_host', 'taunt'] },
  { id: 'guanyu', name: '關羽', faction: 'shu', primaryStat: 'wu', stats: { wu: 97, tong: 95, zhi: 85, zheng: 68, mei: 93 }, priceTier: 'legend', defaultStratagems: ['water_attack', 'taunt', 'ambush'] },
  { id: 'zhangfei', name: '張飛', faction: 'shu', primaryStat: 'wu', stats: { wu: 98, tong: 88, zhi: 45, zheng: 38, mei: 75 }, priceTier: 'legend', defaultStratagems: ['taunt'] },
  { id: 'zhaoyun', name: '趙雲', faction: 'shu', primaryStat: 'wu', stats: { wu: 96, tong: 92, zhi: 78, zheng: 68, mei: 88 }, priceTier: 'legend', defaultStratagems: ['ambush', 'slow'] },
  { id: 'zhugeliang', name: '諸葛亮', faction: 'shu', primaryStat: 'zhi', stats: { wu: 42, tong: 93, zhi: 100, zheng: 96, mei: 94 }, priceTier: 'legend', defaultStratagems: ['empty_fort', 'east_wind', 'borrow_arrows', 'fire'] },
  { id: 'pangtong', name: '龐統', faction: 'shu', primaryStat: 'zhi', stats: { wu: 44, tong: 78, zhi: 96, zheng: 84, mei: 72 }, priceTier: 'legend', defaultStratagems: ['chain', 'besiege_wei', 'fire', 'confuse'] },
  { id: 'jiangwei', name: '姜維', faction: 'shu', primaryStat: 'tong', stats: { wu: 90, tong: 91, zhi: 90, zheng: 74, mei: 82 }, priceTier: 'legend', defaultStratagems: ['ambush', 'rockfall', 'fire', 'confuse'] },
  { id: 'xushu', name: '徐庶', faction: 'shu', primaryStat: 'zhi', stats: { wu: 72, tong: 82, zhi: 92, zheng: 80, mei: 84 }, priceTier: 'elite', defaultStratagems: ['besiege_wei', 'confuse', 'fire', 'slow'] },
  { id: 'wangping', name: '王平', faction: 'shu', primaryStat: 'tong', stats: { wu: 82, tong: 87, zhi: 74, zheng: 66, mei: 75 }, priceTier: 'elite', defaultStratagems: ['rockfall', 'slow'] },
  { id: 'machao', name: '馬超', faction: 'shu', primaryStat: 'wu', stats: { wu: 96, tong: 88, zhi: 54, zheng: 45, mei: 82 }, priceTier: 'legend' },

  // ===== 吳 Wu =====
  // Free starters: 韓當、程普、朱桓
  { id: 'handang', name: '韓當', faction: 'wu', primaryStat: 'wu', stats: { wu: 84, tong: 80, zhi: 58, zheng: 52, mei: 70 }, isStarter: true, priceTier: 'common' },
  { id: 'chengpu', name: '程普', faction: 'wu', primaryStat: 'tong', stats: { wu: 82, tong: 85, zhi: 72, zheng: 68, mei: 78 }, isStarter: true, priceTier: 'common' },
  { id: 'zhuhuan', name: '朱桓', faction: 'wu', primaryStat: 'tong', stats: { wu: 83, tong: 84, zhi: 74, zheng: 64, mei: 70 }, isStarter: true, priceTier: 'common' },
  // Wu Legends & Elites
  { id: 'sunquan', name: '孫權', faction: 'wu', primaryStat: 'mei', stats: { wu: 72, tong: 85, zhi: 82, zheng: 90, mei: 94 }, priceTier: 'legend', defaultStratagems: ['slow', 'fire', 'confuse'] },
  { id: 'zhouyu', name: '周瑜', faction: 'wu', primaryStat: 'zhi', stats: { wu: 76, tong: 95, zhi: 96, zheng: 86, mei: 95 }, priceTier: 'legend', defaultStratagems: ['fire', 'water_attack', 'confuse', 'east_wind'] },
  { id: 'luxun', name: '陸遜', faction: 'wu', primaryStat: 'zhi', stats: { wu: 70, tong: 94, zhi: 95, zheng: 88, mei: 88 }, priceTier: 'legend', defaultStratagems: ['fire', 'ambush', 'confuse', 'slow'] },
  { id: 'lumeng', name: '呂蒙', faction: 'wu', primaryStat: 'tong', stats: { wu: 84, tong: 92, zhi: 89, zheng: 78, mei: 82 }, priceTier: 'legend', defaultStratagems: ['feint_east', 'borrow_path', 'ambush'] },
  { id: 'lusu', name: '魯肅', faction: 'wu', primaryStat: 'zheng', stats: { wu: 56, tong: 82, zhi: 92, zheng: 93, mei: 92 }, priceTier: 'legend', defaultStratagems: ['borrow_arrows', 'confuse', 'slow', 'fire'] },
  { id: 'huanggai', name: '黃蓋', faction: 'wu', primaryStat: 'wu', stats: { wu: 86, tong: 84, zhi: 74, zheng: 64, mei: 80 }, priceTier: 'elite', defaultStratagems: ['bitter_flesh', 'fire'] },
  { id: 'ganning', name: '甘寧', faction: 'wu', primaryStat: 'wu', stats: { wu: 94, tong: 88, zhi: 72, zheng: 52, mei: 78 }, priceTier: 'legend', defaultStratagems: ['ambush', 'fire'] },

  // ===== 群 Qun =====
  // Free starters: 高順、張任、紀靈
  { id: 'gaoshun', name: '高順', faction: 'qun', primaryStat: 'tong', stats: { wu: 86, tong: 88, zhi: 64, zheng: 58, mei: 72 }, isStarter: true, priceTier: 'common' },
  { id: 'zhangren', name: '張任', faction: 'qun', primaryStat: 'tong', stats: { wu: 85, tong: 86, zhi: 75, zheng: 64, mei: 74 }, isStarter: true, priceTier: 'common' },
  { id: 'jiling', name: '紀靈', faction: 'qun', primaryStat: 'wu', stats: { wu: 82, tong: 76, zhi: 54, zheng: 48, mei: 64 }, isStarter: true, priceTier: 'common' },
  // Qun Legends & Elites
  { id: 'lvbu', name: '呂布', faction: 'qun', primaryStat: 'wu', stats: { wu: 100, tong: 90, zhi: 35, zheng: 25, mei: 55 }, priceTier: 'legend' },
  { id: 'diaochan', name: '貂蟬', faction: 'qun', primaryStat: 'mei', stats: { wu: 32, tong: 45, zhi: 86, zheng: 70, mei: 100 }, priceTier: 'legend', defaultStratagems: ['beauty_trap', 'sow_discord', 'confuse'] },
  { id: 'jiaxu', name: '賈詡', faction: 'qun', primaryStat: 'zhi', stats: { wu: 48, tong: 84, zhi: 96, zheng: 84, mei: 62 }, priceTier: 'legend', defaultStratagems: ['sow_discord', 'confuse', 'ten_ambush', 'fire'] },
  { id: 'chengong', name: '陳宮', faction: 'qun', primaryStat: 'zhi', stats: { wu: 52, tong: 78, zhi: 90, zheng: 82, mei: 76 }, priceTier: 'elite', defaultStratagems: ['drive_tiger', 'fire', 'confuse', 'slow'] },
  { id: 'wangyun', name: '王允', faction: 'qun', primaryStat: 'zheng', stats: { wu: 30, tong: 50, zhi: 86, zheng: 88, mei: 82 }, priceTier: 'elite', defaultStratagems: ['beauty_trap', 'sow_discord', 'confuse'] },
  { id: 'menghuo', name: '孟獲', faction: 'qun', primaryStat: 'wu', stats: { wu: 88, tong: 82, zhi: 48, zheng: 45, mei: 82 }, priceTier: 'elite' },
];

export function createInitialGenerals(
  playerFaction: Exclude<FactionId, 'neutral'>,
  fairLevel10 = false,
  allOwned = false
): General[] {
  return GENERAL_SEEDS.map((seed) => {
    const level = fairLevel10 ? 10 : 1;
    const bonusLevels = level - 1;
    const stats: GeneralStats = {
      wu: seed.stats.wu + bonusLevels * (seed.primaryStat === 'wu' ? 2 : 1),
      tong: seed.stats.tong + bonusLevels * (seed.primaryStat === 'tong' ? 2 : 1),
      zhi: seed.stats.zhi + bonusLevels * (seed.primaryStat === 'zhi' ? 2 : 1),
      zheng: seed.stats.zheng + bonusLevels * (seed.primaryStat === 'zheng' ? 2 : 1),
      mei: seed.stats.mei + bonusLevels * (seed.primaryStat === 'mei' ? 2 : 1),
    };
    const maxStamina = 100 + bonusLevels * 3;
    const slots = getMaxStratagemSlots(stats.zhi);
    const defaultList = (seed.defaultStratagems || []).filter((id) =>
      canLearnStratagem(seed.id, stats.zhi, id)
    );
    // Fill remaining slots with learnable battle stratagems
    for (const s of STRATAGEMS) {
      if (defaultList.length >= slots) break;
      if (!defaultList.includes(s.id) && canLearnStratagem(seed.id, stats.zhi, s.id)) {
        defaultList.push(s.id);
      }
    }

    // In Quick Mode: player owns their faction's free starters + 2 iconic generals to make gameplay immediately rich,
    // plus can recruit/buy more. In Battle Royale: player starts with 3 starters and buys from 聚賢閣 / 點將台.
    const isPlayerStarter = seed.faction === playerFaction && Boolean(seed.isStarter);
    const isAiOwned = seed.faction !== playerFaction;

    return {
      id: seed.id,
      name: seed.name,
      faction: seed.faction,
      primaryStat: seed.primaryStat,
      level,
      exp: 0,
      rank: fairLevel10 ? 1 : 0,
      stats,
      stamina: maxStamina,
      maxStamina,
      restTurns: 0,
      loyalty: 90,
      equippedStratagems: defaultList.slice(0, slots),
      equipment: {},
      owned: allOwned || isPlayerStarter || isAiOwned,
      isStarter: seed.isStarter,
      priceTier: seed.priceTier,
      tasks: {
        siegesWon: 0,
        duelsWon: 0,
        stratagemsHit: 0,
        troopsKilled: 0,
        completedTasks: [],
      },
      capturedBy: null,
      cityId: null,
    };
  });
}

export function getShopPrice(tier: 'common' | 'elite' | 'legend' = 'common'): number {
  if (tier === 'legend') return 1200;
  if (tier === 'elite') return 600;
  return 300;
}

export function getCommandCap(general: General): number {
  return 3000 + (general.level - 1) * 500 + general.stats.tong * 30;
}

export function applyLevelUp(general: General): General {
  if (general.level >= 30) return general;
  const nextLevel = general.level + 1;
  const stats: GeneralStats = {
    wu: general.stats.wu + (general.primaryStat === 'wu' ? 2 : 1),
    tong: general.stats.tong + (general.primaryStat === 'tong' ? 2 : 1),
    zhi: general.stats.zhi + (general.primaryStat === 'zhi' ? 2 : 1),
    zheng: general.stats.zheng + (general.primaryStat === 'zheng' ? 2 : 1),
    mei: general.stats.mei + (general.primaryStat === 'mei' ? 2 : 1),
  };
  const maxStamina = general.maxStamina + 3;
  // Auto-equip newly unlocked stratagem if slot opened
  const slots = getMaxStratagemSlots(stats.zhi);
  const equipped = [...general.equippedStratagems];
  if (equipped.length < slots) {
    for (const s of STRATAGEMS) {
      if (equipped.length >= slots) break;
      if (!equipped.includes(s.id) && canLearnStratagem(general.id, stats.zhi, s.id)) {
        equipped.push(s.id);
      }
    }
  }
  return {
    ...general,
    level: nextLevel,
    exp: Math.max(0, general.exp - general.level * 100),
    stats,
    maxStamina,
    stamina: Math.min(maxStamina, general.stamina + 3),
    equippedStratagems: equipped,
  };
}
