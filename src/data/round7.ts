// 第七輪資料表（純資料，無邏輯）：難度、歷史劇本、城池建築、成就、隨機事件。
// 劇本的 ownerOverrides／garrisonScale／generalCity 只用 maps.ts／generals.ts
// 真實存在的 id（已 grep 核對；測試也會逐一驗證對應地圖 preset 內找得到）。
// 兵力一律以「人」計、顯示以萬算（40000 = 4萬），與前六輪一致。

export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTIES: { id: Difficulty; name: string; desc: string }[] = [
  { id: 'easy', name: '簡單', desc: 'AI 兵力較少、不主動打你的城，適合第一次玩或想慢慢統一。' },
  { id: 'normal', name: '普通', desc: 'AI 與你勢均力敵，會正常進攻與擴張。' },
  { id: 'hard', name: '困難', desc: 'AI 兵力更多、會挑弱城與斷糧城下手，還會圍攻與斷你糧道。' },
];

export type ScenarioId = 'guandu' | 'chibi' | 'yiling' | 'wuzhangyuan';

export interface ScenarioDef {
  id: ScenarioId;
  name: string;
  year: string;
  desc: string;
  objective: string;
  mapPreset: 'standard_3k' | 'river_naval' | 'mountain_pass' | 'full_13_provinces';
  suggestedFaction: string;
  ownerOverrides: Record<string, string>; // cityId -> factionId
  garrisonScale: Record<string, number>; // cityId -> 守軍倍率
  generalCity: Record<string, string>; // generalId -> cityId
  economyBonus: { gold: number; food: number }; // 開局給玩家勢力的加成
  turnLimit: number;
  targetCityIds: string[]; // 劇本勝利目標城（全部攻下＝劇本勝利）
}

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'guandu',
    name: '官渡之戰',
    year: '建安五年（200年）',
    desc: '袁紹擁兵十餘萬南下，曹操以少敵多，退守官渡與之相持。燒烏巢、斷袁軍糧道，就能以弱勝強。',
    objective: '奪下官渡渡口與鄴城，擊退袁紹（群雄）大軍。',
    mapPreset: 'standard_3k',
    suggestedFaction: 'wei',
    ownerOverrides: {
      xuchang: 'wei',
      hulao: 'wei',
      runan: 'wei',
      ye: 'qun',
      guandu: 'qun',
    },
    garrisonScale: { guandu: 1.5, ye: 1.3, xuchang: 0.8 },
    generalCity: {
      caocao: 'xuchang',
      guojia: 'xuchang',
      xiahoudun: 'hulao',
      zhangliao: 'runan',
      yuanshao: 'ye',
      tianfeng: 'ye',
      jushou: 'ye',
      yanliang: 'guandu',
      wenchou: 'guandu',
      xuyou: 'guandu',
    },
    economyBonus: { gold: 300, food: 600 },
    turnLimit: 30,
    targetCityIds: ['guandu', 'ye'],
  },
  {
    id: 'chibi',
    name: '赤壁之戰',
    year: '建安十三年（208年）',
    desc: '曹操率大軍南下，孫劉聯軍在赤壁迎戰。借東風、放火船，水戰決勝負。',
    objective: '守住赤壁渡口，並攻下襄陽、江陵，破退魏軍。',
    mapPreset: 'river_naval',
    suggestedFaction: 'wu',
    ownerOverrides: {
      xuchang: 'wei',
      hefei: 'wei',
      xiangyang: 'wei',
      jiangling: 'wei',
      chibi: 'wu',
      chaisang: 'wu',
      jianye: 'wu',
      yiling: 'shu',
      chengdu: 'shu',
      hanzhong: 'shu',
    },
    garrisonScale: { xiangyang: 1.4, jiangling: 1.2, chibi: 1.1 },
    generalCity: {
      zhouyu: 'chibi',
      huanggai: 'chibi',
      ganning: 'chibi',
      sunquan: 'chaisang',
      lusu: 'chaisang',
      zhugeliang: 'yiling', // 第八輪：諸葛亮與劉備同駐夷陵，不再孤身在吳城柴桑
      liubei: 'yiling',
      zhaoyun: 'yiling',
      caocao: 'xiangyang',
      chengyu: 'xiangyang',
      caoren: 'jiangling',
    },
    economyBonus: { gold: 400, food: 800 },
    turnLimit: 30,
    targetCityIds: ['chibi', 'xiangyang', 'jiangling'],
  },
  {
    id: 'yiling',
    name: '夷陵之戰',
    year: '章武二年（222年）',
    desc: '劉備為關羽報仇，率大軍東征伐吳；陸遜堅守夷陵，待蜀軍疲憊再火燒連營。',
    objective: '攻下夷陵渡口與江陵，奪回荊州門戶。',
    mapPreset: 'river_naval',
    suggestedFaction: 'shu',
    ownerOverrides: {
      chengdu: 'shu',
      hanzhong: 'shu',
      yiling: 'wu',
      jiangling: 'wu',
      chibi: 'wu',
      chaisang: 'wu',
      jianye: 'wu',
      hefei: 'wei',
      xiangyang: 'wei',
      xuchang: 'wei',
    },
    garrisonScale: { yiling: 1.4, jiangling: 1.2, chengdu: 0.9 },
    generalCity: {
      liubei: 'chengdu',
      zhaoyun: 'chengdu',
      huangzhong: 'hanzhong',
      weiyan: 'hanzhong',
      luxun: 'yiling',
      zhuhuan: 'yiling',
      lumeng: 'jiangling',
      ganning: 'jiangling',
      sunquan: 'jianye',
    },
    economyBonus: { gold: 500, food: 1000 },
    turnLimit: 30,
    targetCityIds: ['yiling', 'jiangling'],
  },
  {
    id: 'wuzhangyuan',
    name: '五丈原之戰',
    year: '建興十二年（234年）',
    desc: '諸葛亮最後一次北伐，屯兵五丈原與司馬懿相持。糧道與耐心，決定誰先撐不住。',
    objective: '攻下潼關與長安，打開進取中原的大門。',
    mapPreset: 'mountain_pass',
    suggestedFaction: 'shu',
    ownerOverrides: {
      chengdu: 'shu',
      jiange: 'shu',
      hanzhong: 'shu',
      yangping: 'shu',
      changan: 'wei',
      tongguan: 'wei',
      hangu: 'wei',
      luoyang: 'wei',
      xuchang: 'wei',
    },
    garrisonScale: { changan: 1.5, tongguan: 1.3, hanzhong: 1.0 },
    generalCity: {
      zhugeliang: 'hanzhong',
      weiyan: 'hanzhong',
      jiangwei: 'yangping',
      wangping: 'jiange',
      simayi: 'changan',
      haozhao: 'changan',
      caozhang: 'tongguan',
      xuhuang: 'hangu',
    },
    economyBonus: { gold: 400, food: 1200 },
    turnLimit: 40,
    targetCityIds: ['tongguan', 'changan'],
  },
];

export type BuildingId = 'barracks' | 'farm' | 'market' | 'arrowTower' | 'wall';

export const BUILDINGS: { id: BuildingId; name: string; desc: string; maxLevel: number }[] = [
  { id: 'barracks', name: '兵營', desc: '每級招募時多得 5000 兵（0.5萬），駐軍士氣 +1。', maxLevel: 3 },
  { id: 'farm', name: '農田', desc: '每級每回合多產 80 糧食。', maxLevel: 3 },
  { id: 'market', name: '市場', desc: '每級每回合多收 80 金幣。', maxLevel: 3 },
  { id: 'arrowTower', name: '箭塔', desc: '每級守城箭雨傷害 +800，駐軍士氣 +2。', maxLevel: 3 },
  { id: 'wall', name: '城牆', desc: '每級城牆耐久 +10000、城門耐久 +5000，駐軍士氣 +1。', maxLevel: 3 },
];

export const ACHIEVEMENTS: { id: string; name: string; desc: string; target: number }[] = [
  { id: 'generals_10', name: '人才濟濟', desc: '收集 10 位名將', target: 10 },
  { id: 'generals_30', name: '群英薈萃', desc: '收集 30 位名將', target: 30 },
  { id: 'cities_10', name: '割據一方', desc: '同時擁有 10 座城池', target: 10 },
  { id: 'unify', name: '天下歸一', desc: '佔領全部城池，統一三國', target: 1 },
  { id: 'duels_5', name: '單挑好手', desc: '累計單挑獲勝 5 次', target: 5 },
  { id: 'duel_streak_3', name: '連斬三將', desc: '單挑連勝 3 次', target: 3 },
  { id: 'sieges_10', name: '攻城略地', desc: '累計攻城獲勝 10 次', target: 10 },
  { id: 'kills_300k', name: '威震天下', desc: '累計殲敵 30萬（300000）', target: 300000 },
  { id: 'encirclement_win', name: '十面埋伏', desc: '以多面圍攻獲勝 1 次', target: 1 },
  { id: 'surrender_1', name: '不戰而屈人之兵', desc: '勸降成功 1 次', target: 1 },
];

export const ROUND7_EVENTS: { id: string; name: string; desc: string; weight: number }[] = [
  { id: 'yellow_turban', name: '黃巾起義', desc: '黃巾餘黨在一座城附近作亂，民心動搖。', weight: 2 },
  { id: 'locust', name: '蝗災', desc: '蝗蟲過境，田裡的糧食被吃掉一大半。', weight: 2 },
  { id: 'harvest', name: '豐收', desc: '今年風調雨順，糧倉滿滿，百姓開心。', weight: 3 },
  { id: 'general_joins', name: '名將來投', desc: '一位在野名將聽聞你的名聲，前來投效，眾將士氣大振。', weight: 2 },
  { id: 'lord_sick', name: '君主生病', desc: '君主偶感風寒，朝政稍有延誤，民心略降。', weight: 1 },
  { id: 'merchant', name: '商旅來訪', desc: '西域商旅帶來珍奇貨物，市場熱鬧，金幣進帳。', weight: 3 },
];
