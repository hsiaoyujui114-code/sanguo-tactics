import { EquipmentDefinition, RandomEventState, WeatherType } from '../types/game';

export const EQUIPMENT_LIST: EquipmentDefinition[] = [
  // 名馬
  {
    id: 'chitu',
    name: '赤兔馬',
    slot: 'horse',
    costGold: 800,
    statBonus: { wu: 3 },
    moveBonus: 2,
    effectDesc: '移速 +2、撤退必成',
  },
  {
    id: 'dilu',
    name: '的盧馬',
    slot: 'horse',
    costGold: 700,
    statBonus: { mei: 4 },
    moveBonus: 1,
    effectDesc: '每場 1 次致命傷保留 1 兵突圍',
  },
  {
    id: 'jueying',
    name: '絕影',
    slot: 'horse',
    costGold: 650,
    statBonus: { tong: 3 },
    moveBonus: 1,
    effectDesc: '遠程受傷害 -25%',
  },
  {
    id: 'zhuahuang',
    name: '爪黃飛電',
    slot: 'horse',
    costGold: 750,
    statBonus: { mei: 10 },
    moveBonus: 1,
    effectDesc: '魅力 +10、周圍友軍士氣 +10',
  },

  // 神兵
  {
    id: 'fangtian',
    name: '方天畫戟',
    slot: 'weapon',
    costGold: 950,
    statBonus: { wu: 12 },
    effectDesc: '武 +12、普攻橫掃 2 格',
  },
  {
    id: 'qinglong',
    name: '青龍偃月刀',
    slot: 'weapon',
    costGold: 900,
    statBonus: { wu: 10 },
    effectDesc: '武 +10、單挑首擊必暴',
  },
  {
    id: 'zhangba',
    name: '丈八蛇矛',
    slot: 'weapon',
    costGold: 880,
    statBonus: { wu: 10 },
    effectDesc: '武 +10、無視目標 25% 護盾防禦',
  },
  {
    id: 'qinggang',
    name: '青釭／倚天劍',
    slot: 'weapon',
    costGold: 850,
    statBonus: { tong: 8, wu: 4 },
    effectDesc: '破甲 25%、統率 +8',
  },
  {
    id: 'baiyushan',
    name: '白羽扇',
    slot: 'weapon',
    costGold: 850,
    statBonus: { zhi: 10 },
    effectDesc: '智 +10、計謀耗體 -20%',
  },

  // 兵書
  {
    id: 'sunzi',
    name: '孫子兵法',
    slot: 'book',
    costGold: 1000,
    statBonus: { tong: 10 },
    effectDesc: '統 +10、陣型效果 ×1.5',
  },
  {
    id: 'mengde',
    name: '孟德新書',
    slot: 'book',
    costGold: 850,
    statBonus: { zhi: 8 },
    effectDesc: '智 +8、識破機率 +15%',
  },
  {
    id: 'dunjia',
    name: '遁甲天書',
    slot: 'book',
    costGold: 950,
    statBonus: { zhi: 6 },
    effectDesc: '無視天氣放火／水／霧',
  },
  // 國寶（專用 treasure 欄，不佔兵書欄）
  {
    id: 'yuxi',
    name: '傳國玉璽',
    slot: 'treasure',
    costGold: 1500,
    statBonus: { mei: 15 },
    effectDesc: '魅力 +15、每回合政令 +1、全圖討伐焦點',
  },
];

export const EQUIPMENT_MAP: Record<string, EquipmentDefinition> = Object.fromEntries(
  EQUIPMENT_LIST.map((e) => [e.id, e])
);

export const WEATHER_INFO: Record<WeatherType, { name: string; desc: string }> = {
  sunny: { name: '晴', desc: '無特殊修正' },
  rain: { name: '雨', desc: '禁火攻、水攻傷害 +30%' },
  wind: { name: '大風', desc: '火攻擴散 1 格' },
  fog: { name: '大霧', desc: '伏兵傷害 +25%、草船借箭必發' },
  winter: { name: '寒冬', desc: '行軍體耗與糧耗 ×1.5' },
};

export interface BondDefinition {
  id: string;
  name: string;
  generalIds: string[];
  minCount: number;
  desc: string;
}

export const GENERAL_BONDS: BondDefinition[] = [
  {
    id: 'taoyuan',
    name: '桃園三結義',
    generalIds: ['liubei', 'guanyu', 'zhangfei'],
    minCount: 3,
    desc: '士氣不降且連攜傷害 +15%',
  },
  {
    id: 'five_tigers',
    name: '五虎上將',
    generalIds: ['guanyu', 'zhangfei', 'zhaoyun', 'machao', 'huangzhong'],
    minCount: 5,
    desc: '武力 +8',
  },
  {
    id: 'wolong_fengchu',
    name: '臥龍鳳雛',
    generalIds: ['zhugeliang', 'pangtong'],
    minCount: 2,
    desc: '智力 +8、計謀耗體 -20%',
  },
  {
    id: 'five_wei',
    name: '五子良將',
    generalIds: ['zhangliao', 'lejin', 'yujin', 'zhanghe', 'xuhuang'],
    minCount: 5,
    desc: '統率 +8',
  },
  {
    id: 'wu_dudu',
    name: '東吳四都督',
    generalIds: ['zhouyu', 'lusu', 'lumeng', 'luxun'],
    minCount: 4,
    desc: '火攻與水攻傷害 +20%',
  },
];

export const RANDOM_EVENT_TEMPLATES: Omit<RandomEventState, 'remainingTurns'>[] = [
  { id: 'huatuo', name: '華佗雲遊', desc: '全場所有武將立即恢復體力 +30' },
  { id: 'treasure', name: '神兵寶箱', desc: '地圖中央據點刷新神兵寶箱，佔領即可獲得神兵' },
  { id: 'shop_sale', name: '聚賢半價', desc: '聚賢閣與武將升級費用半價（2 回合／60 秒）' },
  { id: 'locust', name: '蝗災減產', desc: '全圖糧草產量減半（2 回合／60 秒）' },
  { id: 'bandits', name: '盜賊四起', desc: '隨機中立或邊境城池出現盜賊襲擾' },
];
