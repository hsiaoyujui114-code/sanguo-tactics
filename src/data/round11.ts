// 第十一輪資料表（純資料，無邏輯）：劇情模式章節、攻城器械、船種、季節。
// 邏輯在 src/utils/round11.ts。所有數值皆為本輪新增，已逐項註解；
// 不改既有平衡（全體／部分攻擊、既有裝備、既有戰役數值都不動）。
// scenarioId 只用 data/round7.ts SCENARIOS 真實存在的 id；
// speaker 用 generals.ts 真實武將姓名（顯示用，不另造 id）。

import type { ScenarioId } from './round7';

// ---------------------------------------------------------------- 劇情模式

export interface StoryChoiceEffect {
  gold: number;
  food: number;
  reputation: number; // 名聲 0..100（套用時 clamp，見 applyStoryChoice）
  morale: number; // 全軍士氣 0..100（套用時 clamp）
}

export interface StoryChoice {
  id: string;
  label: string;
  desc: string;
  effect: StoryChoiceEffect;
}

export interface StoryChapter {
  id: string;
  title: string;
  scenarioId: ScenarioId; // 對應的歷史戰役（新舊皆有）
  intro: string;
  lines: { speaker: string; text: string }[]; // 武將對話，依序播放
  choices: StoryChoice[]; // 至少 2 個，選完套用 effect 進戰役
}

/**
 * 劇情章節（新增數值：每章選擇的 gold／food／reputation／morale 增減）。
 * 量級對照：開局金 1000／糧 1200、戰役 economyBonus 200~600 金，
 * 所以單次選擇落在 ±400 金、±600 糧、±10 名聲／士氣，不會一選定勝負。
 * 七章依年代排：黃巾→董卓→官渡→赤壁→荊州→夷陵→北伐後期。
 */
export const STORY_CHAPTERS: StoryChapter[] = [
  {
    id: 'story_huangjin',
    title: '第一章・蒼天已死',
    scenarioId: 'huangjin',
    intro: '中平元年，張角揭竿，黃巾席捲河北。官軍未集，義軍先行。',
    lines: [
      { speaker: '張角', text: '蒼天已死，黃天當立！歲在甲子，天下大吉！' },
      { speaker: '曹操', text: '黃巾人多勢眾，但多是烏合之眾。先穩住洛陽，再分兵擊破。' },
      { speaker: '劉備', text: '百姓被逼得沒飯吃才反的。打仗之外，也要給他們一條活路。' },
    ],
    choices: [
      {
        id: 'recruit_militia',
        label: '散財募義軍',
        desc: '拿出軍費招募鄉勇，兵源充足、士氣大振，但錢袋見底。',
        effect: { gold: -300, food: 0, reputation: 5, morale: 10 },
      },
      {
        id: 'relieve_refugees',
        label: '開倉賑災民',
        desc: '發糧賑濟流民，仁義之名傳開，糧倉卻空了一截。',
        effect: { gold: 0, food: -400, reputation: 10, morale: 5 },
      },
      {
        id: 'seize_grain',
        label: '強徵軍糧',
        desc: '向地方強徵糧草充軍，糧是夠了，民心卻涼了。',
        effect: { gold: 100, food: 500, reputation: -10, morale: -5 },
      },
    ],
  },
  {
    id: 'story_dongzhuo',
    title: '第二章・會盟討董',
    scenarioId: 'dongzhuo',
    intro: '董卓亂政，十八路諸侯會盟酸棗。聯軍各懷心思，誰先打虎牢關？',
    lines: [
      { speaker: '袁紹', text: '諸位，董卓不除，漢室不存！今日會盟，共討國賊！' },
      { speaker: '曹操', text: '盟主，聯軍若只飲酒觀望，董卓遲早各個擊破。不如先鋒直取虎牢。' },
      { speaker: '孫堅', text: '我江東子弟願為先鋒！只是糧草，還請盟主不要斷我的後路。' },
    ],
    choices: [
      {
        id: 'fund_vanguard',
        label: '資助先鋒軍糧',
        desc: '撥糧給先鋒部隊，聯軍士氣大振。',
        effect: { gold: -100, food: -300, reputation: 5, morale: 10 },
      },
      {
        id: 'host_allies',
        label: '設宴結交諸侯',
        desc: '花錢宴請各路諸侯，名聲與人脈都漲，軍費縮水。',
        effect: { gold: -400, food: -200, reputation: 10, morale: 0 },
      },
      {
        id: 'hoard_supplies',
        label: '囤積糧草自保',
        desc: '別人打仗你囤糧，家底厚了，名聲臭了。',
        effect: { gold: 200, food: 400, reputation: -10, morale: -5 },
      },
    ],
  },
  {
    id: 'story_guandu',
    title: '第三章・烏巢夜火',
    scenarioId: 'guandu',
    intro: '官渡相持，袁紹兵多糧足。許攸深夜來投，帶來烏巢糧倉的秘密。',
    lines: [
      { speaker: '許攸', text: '孟德，袁紹的糧草全屯在烏巢，守將淳于瓊嗜酒無備！' },
      { speaker: '曹操', text: '好！今夜我親自帶兵去燒烏巢。官渡大營，就交給你們守。' },
      { speaker: '郭嘉', text: '主公，此去凶險。留一支兵馬接應，燒完糧立刻撤，不要戀戰。' },
    ],
    choices: [
      {
        id: 'raid_wuchao',
        label: '輕騎夜襲烏巢',
        desc: '燒掉袁軍糧草，全軍士氣爆棚，但出征耗糧不少。',
        effect: { gold: 0, food: -200, reputation: 5, morale: 10 },
      },
      {
        id: 'reward_defectors',
        label: '重賞來投者',
        desc: '厚賞許攸並昭告天下，更多人願意來投，名聲大漲。',
        effect: { gold: -300, food: 0, reputation: 10, morale: 5 },
      },
      {
        id: 'fortify_camp',
        label: '加固官渡大營',
        desc: '花錢修壕溝箭塔，守得穩，但士氣平平。',
        effect: { gold: -200, food: -100, reputation: 0, morale: 5 },
      },
    ],
  },
  {
    id: 'story_chibi',
    title: '第四章・借東風',
    scenarioId: 'chibi',
    intro: '赤壁江面，曹軍鐵索連環。萬事俱備，只欠東風。',
    lines: [
      { speaker: '周瑜', text: '曹軍船隻連成一片，火攻必成。只是這個季節，多半刮西北風……' },
      { speaker: '諸葛亮', text: '都督放心，三日之內，必有東南風。黃蓋的火船，準備好了嗎？' },
      { speaker: '黃蓋', text: '老夫願詐降獻火船！這一把火，燒他個片甲不留！' },
    ],
    choices: [
      {
        id: 'prepare_fireships',
        label: '趕造火船',
        desc: '重金趕造火船與引火物，火攻準備萬全。',
        effect: { gold: -300, food: 0, reputation: 0, morale: 10 },
      },
      {
        id: 'feast_allies',
        label: '犒賞孫劉聯軍',
        desc: '大宴聯軍將士，兩軍同心，名聲士氣雙漲。',
        effect: { gold: -200, food: -300, reputation: 5, morale: 10 },
      },
      {
        id: 'stockpile_arrows',
        label: '囤積箭矢糧草',
        desc: '向民間收購箭矢與糧食，家底變厚，民怨微起。',
        effect: { gold: -100, food: 400, reputation: -5, morale: 0 },
      },
    ],
  },
  {
    id: 'story_jingzhou',
    title: '第五章・白衣渡江',
    scenarioId: 'jingzhou',
    intro: '關羽北伐襄樊，後方空虛。呂蒙稱病、白衣渡江，江陵一夜易主。',
    lines: [
      { speaker: '關羽', text: '襄陽旦夕可下，江陵有烽火台守望，東吳不敢來犯！' },
      { speaker: '呂蒙', text: '士別三日，當刮目相看。烽火台的守兵，我早已買通了。' },
      { speaker: '陸遜', text: '都督，拿下江陵只是第一步，關羽回師，才是真正的考驗。' },
    ],
    choices: [
      {
        id: 'bribe_beacons',
        label: '買通烽火台守兵',
        desc: '花重金買通沿江烽火台，奇襲成功率大增。',
        effect: { gold: -400, food: 0, reputation: -5, morale: 10 },
      },
      {
        id: 'relieve_jingzhou',
        label: '安撫荊州百姓',
        desc: '入城後秋毫無犯、發糧安民，荊州人心歸附。',
        effect: { gold: 0, food: -300, reputation: 10, morale: 5 },
      },
      {
        id: 'loot_jiangling',
        label: '搜刮江陵府庫',
        desc: '搬空府庫充軍費，錢是到手了，名聲也毀了。',
        effect: { gold: 400, food: 200, reputation: -10, morale: -5 },
      },
    ],
  },
  {
    id: 'story_yiling',
    title: '第六章・火燒連營',
    scenarioId: 'yiling',
    intro: '劉備東征伐吳，連營七百里。陸遜堅守不出，只等盛夏乾燥。',
    lines: [
      { speaker: '劉備', text: '雲長之仇，不共戴天！全軍東進，奪回荊州！' },
      { speaker: '陸遜', text: '蜀軍連營依山傍林，盛夏一到，一把火就夠了。諸將，耐心等。' },
      { speaker: '趙雲', text: '陛下，連營太長、糧道太遠，還是分兵守住後路為上。' },
    ],
    choices: [
      {
        id: 'split_camps',
        label: '分營守後路',
        desc: '拆散連營、留兵守糧道，進攻慢了，但不怕火攻。',
        effect: { gold: -100, food: -200, reputation: 0, morale: 5 },
      },
      {
        id: 'rush_advance',
        label: '全軍急進',
        desc: '趁士氣正旺全軍壓上，士氣爆棚，糧耗驚人。',
        effect: { gold: 0, food: -500, reputation: 0, morale: 10 },
      },
      {
        id: 'recruit_jingzhou',
        label: '招攬荊州舊部',
        desc: '散財招攬荊州舊部與蠻兵，名聲士氣雙漲。',
        effect: { gold: -300, food: 0, reputation: 5, morale: 5 },
      },
    ],
  },
  {
    id: 'story_beifa',
    title: '第七章・最後的北伐',
    scenarioId: 'beifa',
    intro: '姜維屢伐中原，蜀漢國力漸疲。鄧艾鍾會分兵壓境，這是最後的機會。',
    lines: [
      { speaker: '姜維', text: '丞相遺志，不敢或忘。哪怕只剩一兵一卒，也要北伐中原！' },
      { speaker: '鄧艾', text: '蜀軍主力被姜維帶在前線，成都空虛。陰平小道，就是我的路。' },
      { speaker: '廖化', text: '大將軍，糧草只夠三個月了。這一仗，必須速決。' },
    ],
    choices: [
      {
        id: 'all_in_northern',
        label: '傾國北伐',
        desc: '把國庫搬空支援前線，士氣衝天，家底見底。',
        effect: { gold: -400, food: -400, reputation: 5, morale: 10 },
      },
      {
        id: 'guard_jiange',
        label: '分兵守劍閣',
        desc: '留重兵守劍閣與陰平小道，後方穩固，前線士氣稍降。',
        effect: { gold: -200, food: -200, reputation: 0, morale: -5 },
      },
      {
        id: 'tuntian_grain',
        label: '屯田積糧再戰',
        desc: '先屯田一年積糧，糧倉滿了，將士卻等得心焦。',
        effect: { gold: 100, food: 600, reputation: 0, morale: -10 },
      },
    ],
  },
];

// ---------------------------------------------------------------- 攻城器械

export interface SiegeEngineDef {
  id: string;
  name: string;
  costGold: number; // 新增：建造一台的金幣（對照裝備 650~1500、建築 200~400）
  gateMult: number; // 新增：對城門傷害倍率（siegeEngineDamage 用）
  wallMult: number; // 新增：對城牆傷害倍率
  range: number; // 新增：射程（格）；投石車最遠、衝車貼身
  desc: string;
}

export const SIEGE_ENGINES: SiegeEngineDef[] = [
  {
    id: 'catapult',
    name: '投石車',
    costGold: 600,
    gateMult: 0.8, // 砸城牆厲害，砸城門稍弱
    wallMult: 1.6,
    range: 3,
    desc: '遠距離拋石砸牆，城牆傷害 ×1.6、城門 ×0.8，射程 3 格。',
  },
  {
    id: 'siege_tower',
    name: '井闌',
    costGold: 500,
    gateMult: 0.6,
    wallMult: 1.2, // 高台壓制牆頭守軍，兼打城牆
    range: 2,
    desc: '高聳箭塔壓制牆頭，城牆傷害 ×1.2、城門 ×0.6，射程 2 格。',
  },
  {
    id: 'battering_ram',
    name: '衝車',
    costGold: 400,
    gateMult: 1.8, // 專撞城門
    wallMult: 0.5,
    range: 1,
    desc: '貼身撞擊城門，城門傷害 ×1.8、城牆 ×0.5，射程 1 格。',
  },
];

// ---------------------------------------------------------------- 水戰船種

export interface ShipTypeDef {
  id: string;
  name: string;
  atkMult: number; // 新增：水戰攻擊倍率（navalWindModifier 基礎值）
  defMult: number; // 新增：水戰防禦倍率
  moveBonus: number; // 新增：移動格數加減（連環船笨重 -1）
  desc: string;
}

export const SHIP_TYPES: ShipTypeDef[] = [
  {
    id: 'mengchong',
    name: '艨艟',
    atkMult: 1.1,
    defMult: 1.0,
    moveBonus: 1,
    desc: '蒙牛皮的快速突擊船，攻 ×1.1、移動 +1，適合搶渡口。',
  },
  {
    id: 'louchuan',
    name: '樓船',
    atkMult: 1.2,
    defMult: 1.3,
    moveBonus: 0,
    desc: '三層高樓大船，攻 ×1.2、防 ×1.3，水上堡壘。',
  },
  {
    id: 'huochuan',
    name: '火船',
    atkMult: 1.5,
    defMult: 0.7,
    moveBonus: 1,
    desc: '滿載引火物的自殺船，攻 ×1.5 但防 ×0.7、移動 +1，一撞就燒。',
  },
  {
    id: 'lianhuan',
    name: '連環船',
    atkMult: 0.9,
    defMult: 1.4,
    moveBonus: -1,
    desc: '鐵索連環的大船陣，防 ×1.4 但攻 ×0.9、移動 -1，最怕火船。',
  },
];

// ---------------------------------------------------------------- 季節

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export const SEASON_NAMES: Record<Season, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬',
};

/**
 * 季節基礎效果（新增數值，seasonEffects 再疊天氣）：
 * - 冬：糧耗 ×1.5（與 WEATHER_INFO 寒冬「糧耗 ×1.5」一致）、火計 ×0.8、行軍體耗 ×1.4
 * - 夏：火計 ×1.2（乾燥易燃）、伏兵 ×0.95（草木雖茂但日長難藏）、體耗 ×1.05
 * - 秋：豐收糧耗 ×0.8、火計 ×1.1（秋高氣爽）
 * - 春：糧耗 ×0.9、伏兵 ×1.1（春雨泥濘易伏）、體耗 ×0.95
 */
export const SEASON_BASE_EFFECTS: Record<
  Season,
  { foodMult: number; fireMult: number; ambushMult: number; moveStaminaMult: number; desc: string }
> = {
  spring: {
    foodMult: 0.9,
    fireMult: 1.0,
    ambushMult: 1.1,
    moveStaminaMult: 0.95,
    desc: '春耕播種，糧耗略降；春雨泥濘，伏兵更易得手。',
  },
  summer: {
    foodMult: 1.0,
    fireMult: 1.2,
    ambushMult: 0.95,
    moveStaminaMult: 1.05,
    desc: '盛夏乾燥，火計威力大增；天熱行軍更耗體力。',
  },
  autumn: {
    foodMult: 0.8,
    fireMult: 1.1,
    ambushMult: 1.05,
    moveStaminaMult: 1.0,
    desc: '秋收豐年，糧耗大降；秋高氣爽，火計略強。',
  },
  winter: {
    foodMult: 1.5,
    fireMult: 0.8,
    ambushMult: 1.0,
    moveStaminaMult: 1.4,
    desc: '寒冬糧耗 ×1.5、行軍體耗 ×1.4，火計也燒不旺。',
  },
};
