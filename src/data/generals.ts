import { FactionId, General, GeneralStats } from '../types/game';
import { canLearnStratagem, getMaxStratagemSlots, STRATAGEMS } from './stratagems';

export interface GeneralSeed {
  id: string;
  name: string;
  title: string;
  faction: Exclude<FactionId, 'neutral'>;
  primaryStat: keyof GeneralStats;
  stats: GeneralStats;
  isStarter?: boolean;
  priceTier: 'common' | 'elite' | 'legend';
  defaultStratagems?: string[];
}

export const GENERAL_SEEDS: GeneralSeed[] = [
  // ===================== 魏 Wei (24名) =====================
  { id: 'caocao', name: '曹操', title: '魏武帝', faction: 'wei', primaryStat: 'tong', stats: { wu: 78, tong: 96, zhi: 92, zheng: 95, mei: 96 }, priceTier: 'legend', defaultStratagems: ['cut_supply', 'loot_in_fire', 'escape_gold', 'reverse_host'] },
  { id: 'simayi', name: '司馬懿', title: '冢虎軍師', faction: 'wei', primaryStat: 'zhi', stats: { wu: 66, tong: 94, zhi: 97, zheng: 92, mei: 84 }, priceTier: 'legend', defaultStratagems: ['wait_at_ease', 'confuse', 'borrow_path', 'empty_fort'] },
  { id: 'guojia', name: '郭嘉', title: '鬼才奉孝', faction: 'wei', primaryStat: 'zhi', stats: { wu: 38, tong: 74, zhi: 96, zheng: 85, mei: 88 }, priceTier: 'legend', defaultStratagems: ['confuse', 'ten_ambush', 'fire', 'sow_discord'] },
  { id: 'xunyu', name: '荀彧', title: '王佐之才', faction: 'wei', primaryStat: 'zheng', stats: { wu: 42, tong: 70, zhi: 94, zheng: 98, mei: 92 }, priceTier: 'legend', defaultStratagems: ['false_report', 'drive_tiger', 'confuse', 'slow'] },
  { id: 'xunyou', name: '荀攸', title: '謀主公達', faction: 'wei', primaryStat: 'zhi', stats: { wu: 45, tong: 78, zhi: 94, zheng: 88, mei: 80 }, priceTier: 'legend', defaultStratagems: ['water_attack', 'false_report', 'fire', 'confuse'] },
  { id: 'zhangliao', name: '張遼', title: '威震逍遙津', faction: 'wei', primaryStat: 'tong', stats: { wu: 92, tong: 93, zhi: 78, zheng: 68, mei: 84 }, priceTier: 'legend', defaultStratagems: ['night_raid', 'ambush'] },
  { id: 'xiahoudun', name: '夏侯惇', title: '獨眼大將軍', faction: 'wei', primaryStat: 'wu', stats: { wu: 91, tong: 88, zhi: 64, zheng: 72, mei: 82 }, priceTier: 'elite', defaultStratagems: ['back_to_water', 'taunt'] },
  { id: 'xiahouyuan', name: '夏侯淵', title: '疾風神射', faction: 'wei', primaryStat: 'wu', stats: { wu: 91, tong: 86, zhi: 64, zheng: 56, mei: 75 }, priceTier: 'elite', defaultStratagems: ['ambush', 'arrow_rain'] },
  { id: 'dianwei', name: '典韋', title: '古之惡來', faction: 'wei', primaryStat: 'wu', stats: { wu: 96, tong: 74, zhi: 40, zheng: 32, mei: 65 }, priceTier: 'legend', defaultStratagems: ['back_to_water'] },
  { id: 'xuchu', name: '許褚', title: '虎癡仲康', faction: 'wei', primaryStat: 'wu', stats: { wu: 96, tong: 76, zhi: 42, zheng: 34, mei: 68 }, priceTier: 'legend', defaultStratagems: ['taunt'] },
  { id: 'caoren', name: '曹仁', title: '鐵壁大司馬', faction: 'wei', primaryStat: 'tong', stats: { wu: 86, tong: 92, zhi: 74, zheng: 68, mei: 78 }, priceTier: 'legend', defaultStratagems: ['eight_gates', 'slow'] },
  { id: 'xuhuang', name: '徐晃', title: '周亞夫之風', faction: 'wei', primaryStat: 'wu', stats: { wu: 90, tong: 89, zhi: 72, zheng: 60, mei: 75 }, priceTier: 'elite', defaultStratagems: ['ambush', 'slow'] },
  { id: 'zhanghe', name: '張郃', title: '巧變名將', faction: 'wei', primaryStat: 'tong', stats: { wu: 89, tong: 89, zhi: 76, zheng: 65, mei: 76 }, priceTier: 'elite', defaultStratagems: ['ambush', 'lure_tiger'] },
  { id: 'yujin', name: '于禁', title: '毅重將軍', faction: 'wei', primaryStat: 'tong', stats: { wu: 80, tong: 86, zhi: 70, zheng: 66, mei: 62 }, priceTier: 'common', defaultStratagems: ['slow', 'wait_at_ease'] },
  { id: 'lejin', name: '樂進', title: '先登猛將', faction: 'wei', primaryStat: 'wu', stats: { wu: 84, tong: 82, zhi: 60, zheng: 55, mei: 70 }, isStarter: true, priceTier: 'common', defaultStratagems: ['taunt', 'ambush'] },
  { id: 'caohong', name: '曹洪', title: '護駕將軍', faction: 'wei', primaryStat: 'wu', stats: { wu: 81, tong: 78, zhi: 58, zheng: 54, mei: 68 }, isStarter: true, priceTier: 'common', defaultStratagems: ['taunt'] },
  { id: 'lidian', name: '李典', title: '儒雅將軍', faction: 'wei', primaryStat: 'tong', stats: { wu: 77, tong: 80, zhi: 76, zheng: 70, mei: 74 }, isStarter: true, priceTier: 'common', defaultStratagems: ['slow', 'confuse'] },
  { id: 'chengyu', name: '程昱', title: '十面埋伏', faction: 'wei', primaryStat: 'zhi', stats: { wu: 56, tong: 78, zhi: 90, zheng: 82, mei: 66 }, priceTier: 'elite', defaultStratagems: ['ten_ambush', 'ambush', 'fire', 'confuse'] },
  { id: 'haozhao', name: '郝昭', title: '陳倉鐵壁', faction: 'wei', primaryStat: 'tong', stats: { wu: 80, tong: 89, zhi: 78, zheng: 72, mei: 76 }, priceTier: 'elite', defaultStratagems: ['slow', 'rockfall'] },
  { id: 'dengai', name: '鄧艾', title: '偷渡陰平', faction: 'wei', primaryStat: 'tong', stats: { wu: 86, tong: 93, zhi: 92, zheng: 84, mei: 74 }, priceTier: 'legend', defaultStratagems: ['secret_chencang', 'rockfall', 'ambush', 'slow'] },
  { id: 'pangde', name: '龐德', title: '抬棺決戰', faction: 'wei', primaryStat: 'wu', stats: { wu: 93, tong: 84, zhi: 60, zheng: 48, mei: 72 }, priceTier: 'elite', defaultStratagems: ['back_to_water', 'arrow_rain'] },
  { id: 'caozhang', name: '曹彰', title: '黃鬚兒', faction: 'wei', primaryStat: 'wu', stats: { wu: 90, tong: 82, zhi: 55, zheng: 48, mei: 74 }, priceTier: 'elite', defaultStratagems: ['goad_morale'] },
  { id: 'manchong', name: '滿寵', title: '江淮防線', faction: 'wei', primaryStat: 'zheng', stats: { wu: 68, tong: 84, zhi: 84, zheng: 86, mei: 74 }, priceTier: 'common', defaultStratagems: ['wait_at_ease', 'fire', 'slow'] },
  { id: 'zhonghui', name: '鍾會', title: '伐蜀統帥', faction: 'wei', primaryStat: 'zhi', stats: { wu: 62, tong: 82, zhi: 91, zheng: 84, mei: 70 }, priceTier: 'elite', defaultStratagems: ['sow_discord', 'confuse', 'fire', 'false_report'] },

  // ===================== 蜀 Shu (23名) =====================
  { id: 'liubei', name: '劉備', title: '漢昭烈帝', faction: 'shu', primaryStat: 'mei', stats: { wu: 76, tong: 84, zhi: 78, zheng: 82, mei: 99 }, priceTier: 'legend', defaultStratagems: ['goad_morale', 'reverse_host'] },
  { id: 'guanyu', name: '關羽', title: '武聖雲長', faction: 'shu', primaryStat: 'wu', stats: { wu: 97, tong: 95, zhi: 85, zheng: 68, mei: 93 }, priceTier: 'legend', defaultStratagems: ['water_attack', 'taunt', 'ambush'] },
  { id: 'zhangfei', name: '張飛', title: '萬人敵益德', faction: 'shu', primaryStat: 'wu', stats: { wu: 98, tong: 88, zhi: 45, zheng: 38, mei: 75 }, priceTier: 'legend', defaultStratagems: ['taunt'] },
  { id: 'zhaoyun', name: '趙雲', title: '常勝將軍', faction: 'shu', primaryStat: 'wu', stats: { wu: 96, tong: 92, zhi: 78, zheng: 68, mei: 88 }, priceTier: 'legend', defaultStratagems: ['escape_gold', 'ambush'] },
  { id: 'machao', name: '馬超', title: '錦馬超', faction: 'shu', primaryStat: 'wu', stats: { wu: 96, tong: 88, zhi: 54, zheng: 45, mei: 82 }, priceTier: 'legend', defaultStratagems: ['goad_morale'] },
  { id: 'huangzhong', name: '黃忠', title: '老當益壯', faction: 'shu', primaryStat: 'wu', stats: { wu: 94, tong: 86, zhi: 64, zheng: 52, mei: 78 }, priceTier: 'legend', defaultStratagems: ['arrow_rain', 'ambush'] },
  { id: 'zhugeliang', name: '諸葛亮', title: '臥龍丞相', faction: 'shu', primaryStat: 'zhi', stats: { wu: 42, tong: 93, zhi: 100, zheng: 96, mei: 94 }, priceTier: 'legend', defaultStratagems: ['empty_fort', 'east_wind', 'borrow_arrows', 'attack_heart'] },
  { id: 'pangtong', name: '龐統', title: '鳳雛先生', faction: 'shu', primaryStat: 'zhi', stats: { wu: 44, tong: 78, zhi: 96, zheng: 84, mei: 72 }, priceTier: 'legend', defaultStratagems: ['chain', 'besiege_wei', 'fire', 'confuse'] },
  { id: 'fazheng', name: '法正', title: '定軍奇謀', faction: 'shu', primaryStat: 'zhi', stats: { wu: 50, tong: 82, zhi: 95, zheng: 82, mei: 74 }, priceTier: 'legend', defaultStratagems: ['lure_tiger', 'confuse', 'fire', 'ambush'] },
  { id: 'jiangwei', name: '姜維', title: '幼麟北伐', faction: 'shu', primaryStat: 'tong', stats: { wu: 90, tong: 91, zhi: 90, zheng: 74, mei: 82 }, priceTier: 'legend', defaultStratagems: ['ambush', 'rockfall', 'fire', 'confuse'] },
  { id: 'weiyan', name: '魏延', title: '子午谷奇兵', faction: 'shu', primaryStat: 'wu', stats: { wu: 92, tong: 86, zhi: 72, zheng: 52, mei: 62 }, priceTier: 'elite', defaultStratagems: ['night_raid', 'ambush'] },
  { id: 'xushu', name: '徐庶', title: '破八門軍師', faction: 'shu', primaryStat: 'zhi', stats: { wu: 72, tong: 82, zhi: 92, zheng: 80, mei: 84 }, priceTier: 'elite', defaultStratagems: ['eight_gates', 'besiege_wei', 'confuse', 'fire'] },
  { id: 'huangyueying', name: '黃月英', title: '奇巧機巧', faction: 'shu', primaryStat: 'zhi', stats: { wu: 46, tong: 76, zhi: 92, zheng: 86, mei: 82 }, priceTier: 'elite', defaultStratagems: ['fire', 'rockfall', 'confuse', 'slow'] },
  { id: 'wangping', name: '王平', title: '漢中磐石', faction: 'shu', primaryStat: 'tong', stats: { wu: 82, tong: 87, zhi: 76, zheng: 66, mei: 75 }, priceTier: 'elite', defaultStratagems: ['rockfall', 'slow'] },
  { id: 'guanping', name: '關平', title: '坦腹虎子', faction: 'shu', primaryStat: 'wu', stats: { wu: 85, tong: 82, zhi: 68, zheng: 62, mei: 78 }, priceTier: 'common', defaultStratagems: ['taunt', 'ambush'] },
  { id: 'zhoucang', name: '周倉', title: '扛刀猛士', faction: 'shu', primaryStat: 'wu', stats: { wu: 83, tong: 72, zhi: 48, zheng: 40, mei: 66 }, isStarter: true, priceTier: 'common', defaultStratagems: ['taunt'] },
  { id: 'guanxing', name: '關興', title: '青龍傳人', faction: 'shu', primaryStat: 'wu', stats: { wu: 86, tong: 80, zhi: 66, zheng: 60, mei: 76 }, priceTier: 'common', defaultStratagems: ['ambush', 'goad_morale'] },
  { id: 'zhangbao', name: '張苞', title: '蛇矛傳人', faction: 'shu', primaryStat: 'wu', stats: { wu: 87, tong: 78, zhi: 52, zheng: 45, mei: 72 }, priceTier: 'common', defaultStratagems: ['taunt'] },
  { id: 'madai', name: '馬岱', title: '西涼伏兵', faction: 'shu', primaryStat: 'wu', stats: { wu: 85, tong: 81, zhi: 65, zheng: 55, mei: 74 }, priceTier: 'common', defaultStratagems: ['ambush', 'arrow_rain'] },
  { id: 'masu', name: '馬謖', title: '攻心參軍', faction: 'shu', primaryStat: 'zhi', stats: { wu: 58, tong: 72, zhi: 86, zheng: 78, mei: 72 }, priceTier: 'common', defaultStratagems: ['attack_heart', 'rockfall', 'confuse'] },
  { id: 'liaohua', name: '廖化', title: '蜀中先鋒', faction: 'shu', primaryStat: 'tong', stats: { wu: 78, tong: 80, zhi: 66, zheng: 60, mei: 74 }, priceTier: 'common', defaultStratagems: ['slow', 'escape_gold'] },
  { id: 'mizhu', name: '麋竺', title: '安漢將軍', faction: 'shu', primaryStat: 'zheng', stats: { wu: 36, tong: 54, zhi: 72, zheng: 85, mei: 82 }, isStarter: true, priceTier: 'common', defaultStratagems: ['wait_at_ease', 'slow'] },
  { id: 'jianyong', name: '簡雍', title: '昭德將軍', faction: 'shu', primaryStat: 'mei', stats: { wu: 42, tong: 56, zhi: 74, zheng: 78, mei: 80 }, isStarter: true, priceTier: 'common', defaultStratagems: ['confuse', 'slow'] },

  // ===================== 吳 Wu (21名) =====================
  { id: 'sunquan', name: '孫權', title: '吳大帝', faction: 'wu', primaryStat: 'mei', stats: { wu: 72, tong: 85, zhi: 82, zheng: 90, mei: 94 }, priceTier: 'legend', defaultStratagems: ['goad_morale', 'fire', 'confuse'] },
  { id: 'sunce', name: '孫策', title: '江東小霸王', faction: 'wu', primaryStat: 'wu', stats: { wu: 95, tong: 91, zhi: 74, zheng: 70, mei: 92 }, priceTier: 'legend', defaultStratagems: ['goad_morale', 'night_raid'] },
  { id: 'sunjian', name: '孫堅', title: '江東猛虎', faction: 'wu', primaryStat: 'wu', stats: { wu: 93, tong: 92, zhi: 76, zheng: 74, mei: 90 }, priceTier: 'legend', defaultStratagems: ['goad_morale', 'back_to_water'] },
  { id: 'zhouyu', name: '周瑜', title: '赤壁大都督', faction: 'wu', primaryStat: 'zhi', stats: { wu: 76, tong: 95, zhi: 96, zheng: 86, mei: 95 }, priceTier: 'legend', defaultStratagems: ['fire', 'fire_camps', 'water_attack', 'east_wind'] },
  { id: 'luxun', name: '陸遜', title: '火燒連營', faction: 'wu', primaryStat: 'zhi', stats: { wu: 70, tong: 94, zhi: 95, zheng: 88, mei: 88 }, priceTier: 'legend', defaultStratagems: ['fire_camps', 'fire', 'wait_at_ease', 'confuse'] },
  { id: 'lumeng', name: '呂蒙', title: '白衣渡江', faction: 'wu', primaryStat: 'tong', stats: { wu: 84, tong: 92, zhi: 89, zheng: 78, mei: 82 }, priceTier: 'legend', defaultStratagems: ['feint_east', 'borrow_path', 'ambush'] },
  { id: 'lusu', name: '魯肅', title: '榻上策謀主', faction: 'wu', primaryStat: 'zheng', stats: { wu: 56, tong: 82, zhi: 92, zheng: 93, mei: 92 }, priceTier: 'legend', defaultStratagems: ['borrow_arrows', 'attack_heart', 'confuse', 'fire'] },
  { id: 'taishici', name: '太史慈', title: '神射子義', faction: 'wu', primaryStat: 'wu', stats: { wu: 94, tong: 86, zhi: 70, zheng: 60, mei: 82 }, priceTier: 'legend', defaultStratagems: ['arrow_rain', 'ambush'] },
  { id: 'ganning', name: '甘寧', title: '錦帆百騎劫營', faction: 'wu', primaryStat: 'wu', stats: { wu: 94, tong: 88, zhi: 74, zheng: 52, mei: 78 }, priceTier: 'legend', defaultStratagems: ['night_raid', 'loot_in_fire'] },
  { id: 'zhoutai', name: '周泰', title: '不屈虎衛', faction: 'wu', primaryStat: 'wu', stats: { wu: 91, tong: 84, zhi: 54, zheng: 46, mei: 74 }, priceTier: 'elite', defaultStratagems: ['back_to_water'] },
  { id: 'huanggai', name: '黃蓋', title: '苦肉老將', faction: 'wu', primaryStat: 'wu', stats: { wu: 86, tong: 84, zhi: 76, zheng: 64, mei: 80 }, priceTier: 'elite', defaultStratagems: ['bitter_flesh', 'fire'] },
  { id: 'lingtong', name: '凌統', title: '國士之風', faction: 'wu', primaryStat: 'wu', stats: { wu: 89, tong: 82, zhi: 64, zheng: 56, mei: 76 }, priceTier: 'elite', defaultStratagems: ['ambush', 'goad_morale'] },
  { id: 'xusheng', name: '徐盛', title: '疑城退敵', faction: 'wu', primaryStat: 'tong', stats: { wu: 83, tong: 87, zhi: 80, zheng: 68, mei: 74 }, priceTier: 'elite', defaultStratagems: ['false_report', 'fire', 'slow'] },
  { id: 'dingfeng', name: '丁奉', title: '雪中奮短兵', faction: 'wu', primaryStat: 'wu', stats: { wu: 86, tong: 84, zhi: 74, zheng: 62, mei: 72 }, priceTier: 'elite', defaultStratagems: ['night_raid', 'ambush'] },
  { id: 'lukang', name: '陸抗', title: '東吳最後名將', faction: 'wu', primaryStat: 'tong', stats: { wu: 74, tong: 92, zhi: 90, zheng: 84, mei: 86 }, priceTier: 'legend', defaultStratagems: ['lure_tiger', 'fire', 'wait_at_ease', 'confuse'] },
  { id: 'chengpu', name: '程普', title: '三朝老臣', faction: 'wu', primaryStat: 'tong', stats: { wu: 82, tong: 85, zhi: 72, zheng: 68, mei: 78 }, isStarter: true, priceTier: 'common', defaultStratagems: ['slow', 'fire'] },
  { id: 'handang', name: '韓當', title: '解煩老將', faction: 'wu', primaryStat: 'wu', stats: { wu: 84, tong: 80, zhi: 58, zheng: 52, mei: 70 }, isStarter: true, priceTier: 'common', defaultStratagems: ['arrow_rain'] },
  { id: 'zhuhuan', name: '朱桓', title: '濡須大捷', faction: 'wu', primaryStat: 'tong', stats: { wu: 83, tong: 84, zhi: 74, zheng: 64, mei: 70 }, isStarter: true, priceTier: 'common', defaultStratagems: ['ambush', 'fire'] },
  { id: 'zhangzhao', name: '張昭', title: '內事不決', faction: 'wu', primaryStat: 'zheng', stats: { wu: 30, tong: 50, zhi: 84, zheng: 96, mei: 82 }, priceTier: 'elite', defaultStratagems: ['wait_at_ease', 'confuse', 'slow'] },
  { id: 'xiaoqiao', name: '小喬', title: '江東絕色', faction: 'wu', primaryStat: 'mei', stats: { wu: 34, tong: 46, zhi: 80, zheng: 68, mei: 96 }, priceTier: 'elite', defaultStratagems: ['beauty_trap', 'goad_morale', 'confuse'] },
  { id: 'daqiao', name: '大喬', title: '江東國色', faction: 'wu', primaryStat: 'mei', stats: { wu: 32, tong: 48, zhi: 78, zheng: 72, mei: 96 }, priceTier: 'elite', defaultStratagems: ['beauty_trap', 'slow'] },

  // ===================== 群 Qun (21名) =====================
  { id: 'lvbu', name: '呂布', title: '飛將軍奉先', faction: 'qun', primaryStat: 'wu', stats: { wu: 100, tong: 90, zhi: 35, zheng: 25, mei: 55 }, priceTier: 'legend', defaultStratagems: ['back_to_water'] },
  { id: 'diaochan', name: '貂蟬', title: '閉月連環', faction: 'qun', primaryStat: 'mei', stats: { wu: 32, tong: 45, zhi: 86, zheng: 70, mei: 100 }, priceTier: 'legend', defaultStratagems: ['beauty_trap', 'sow_discord', 'confuse'] },
  { id: 'jiaxu', name: '賈詡', title: '毒士文和', faction: 'qun', primaryStat: 'zhi', stats: { wu: 48, tong: 84, zhi: 96, zheng: 84, mei: 62 }, priceTier: 'legend', defaultStratagems: ['sow_discord', 'poison_mist', 'confuse', 'ten_ambush'] },
  { id: 'zhangjiao', name: '張角', title: '大賢良師', faction: 'qun', primaryStat: 'mei', stats: { wu: 52, tong: 82, zhi: 92, zheng: 74, mei: 94 }, priceTier: 'legend', defaultStratagems: ['thunder_sky', 'east_wind', 'confuse', 'fire'] },
  { id: 'yuanshao', name: '袁紹', title: '四世三公', faction: 'qun', primaryStat: 'mei', stats: { wu: 70, tong: 84, zhi: 72, zheng: 80, mei: 90 }, priceTier: 'elite', defaultStratagems: ['goad_morale', 'slow'] },
  { id: 'yanliang', name: '顏良', title: '河北上將', faction: 'qun', primaryStat: 'wu', stats: { wu: 94, tong: 82, zhi: 48, zheng: 40, mei: 68 }, priceTier: 'legend', defaultStratagems: ['back_to_water'] },
  { id: 'wenchou', name: '文醜', title: '河北名將', faction: 'qun', primaryStat: 'wu', stats: { wu: 93, tong: 80, zhi: 50, zheng: 42, mei: 68 }, priceTier: 'legend', defaultStratagems: ['arrow_rain'] },
  { id: 'dongzhuo', name: '董卓', title: '西涼魔王', faction: 'qun', primaryStat: 'wu', stats: { wu: 86, tong: 82, zhi: 68, zheng: 40, mei: 35 }, priceTier: 'elite', defaultStratagems: ['loot_in_fire', 'taunt'] },
  { id: 'huaxiong', name: '華雄', title: '汜水猛將', faction: 'qun', primaryStat: 'wu', stats: { wu: 91, tong: 80, zhi: 52, zheng: 38, mei: 62 }, priceTier: 'elite', defaultStratagems: ['taunt'] },
  { id: 'chengong', name: '陳宮', title: '智謀公台', faction: 'qun', primaryStat: 'zhi', stats: { wu: 52, tong: 78, zhi: 90, zheng: 82, mei: 76 }, priceTier: 'elite', defaultStratagems: ['drive_tiger', 'fire', 'confuse', 'slow'] },
  { id: 'gaoshun', name: '高順', title: '陷陣營統領', faction: 'qun', primaryStat: 'tong', stats: { wu: 86, tong: 89, zhi: 64, zheng: 58, mei: 72 }, isStarter: true, priceTier: 'common', defaultStratagems: ['back_to_water', 'slow'] },
  { id: 'zhangren', name: '張任', title: '落鳳坡名將', faction: 'qun', primaryStat: 'tong', stats: { wu: 85, tong: 87, zhi: 76, zheng: 64, mei: 74 }, isStarter: true, priceTier: 'common', defaultStratagems: ['ambush', 'arrow_rain'] },
  { id: 'jiling', name: '紀靈', title: '三尖兩刃刀', faction: 'qun', primaryStat: 'wu', stats: { wu: 82, tong: 76, zhi: 54, zheng: 48, mei: 64 }, isStarter: true, priceTier: 'common', defaultStratagems: ['taunt'] },
  { id: 'gongsunzan', name: '公孫瓚', title: '白馬將軍', faction: 'qun', primaryStat: 'tong', stats: { wu: 85, tong: 86, zhi: 66, zheng: 60, mei: 78 }, priceTier: 'elite', defaultStratagems: ['arrow_rain', 'goad_morale'] },
  { id: 'mateng', name: '馬騰', title: '西涼太守', faction: 'qun', primaryStat: 'tong', stats: { wu: 84, tong: 85, zhi: 62, zheng: 64, mei: 82 }, priceTier: 'elite', defaultStratagems: ['goad_morale', 'ambush'] },
  { id: 'menghuo', name: '孟獲', title: '南蠻王', faction: 'nanman', primaryStat: 'wu', stats: { wu: 88, tong: 82, zhi: 52, zheng: 45, mei: 82 }, priceTier: 'elite', defaultStratagems: ['poison_mist'] },
  { id: 'zhurong', name: '祝融', title: '火神後裔', faction: 'nanman', primaryStat: 'wu', stats: { wu: 87, tong: 78, zhi: 64, zheng: 48, mei: 84 }, priceTier: 'elite', defaultStratagems: ['poison_mist', 'fire'] },
  { id: 'mengyou', name: '孟優', title: '南蠻副王', faction: 'nanman', primaryStat: 'wu', stats: { wu: 76, tong: 70, zhi: 58, zheng: 40, mei: 65 }, priceTier: 'common', defaultStratagems: ['poison_mist'] },
  { id: 'wutugu', name: '兀突骨', title: '藤甲兵首領', faction: 'nanman', primaryStat: 'wu', stats: { wu: 90, tong: 75, zhi: 42, zheng: 38, mei: 60 }, priceTier: 'elite', defaultStratagems: ['poison_mist'] },
  { id: 'shamoke', name: '沙摩柯', title: '五溪蠻王', faction: 'nanman', primaryStat: 'wu', stats: { wu: 84, tong: 72, zhi: 50, zheng: 42, mei: 62 }, priceTier: 'common', defaultStratagems: ['ambush'] },
  { id: 'tianfeng', name: '田豐', title: '河北名謀', faction: 'qun', primaryStat: 'zhi', stats: { wu: 40, tong: 74, zhi: 92, zheng: 88, mei: 74 }, priceTier: 'elite', defaultStratagems: ['wait_at_ease', 'confuse', 'fire', 'false_report'] },
  { id: 'jushou', name: '沮授', title: '監軍大謀', faction: 'qun', primaryStat: 'zhi', stats: { wu: 44, tong: 78, zhi: 91, zheng: 86, mei: 78 }, priceTier: 'elite', defaultStratagems: ['slow', 'confuse', 'fire', 'false_report'] },
  { id: 'wangyun', name: '王允', title: '連環計司徒', faction: 'qun', primaryStat: 'zheng', stats: { wu: 30, tong: 50, zhi: 86, zheng: 88, mei: 82 }, priceTier: 'common', defaultStratagems: ['beauty_trap', 'sow_discord', 'confuse'] },
  { id: 'xuyou', name: '許攸', title: '獻計烏巢', faction: 'qun', primaryStat: 'zhi', stats: { wu: 40, tong: 60, zhi: 86, zheng: 76, mei: 52 }, priceTier: 'common', defaultStratagems: ['cut_supply', 'sow_discord', 'fire'] },
];

// 雙軌升級之任務軌門檻：單項達標升 1 級（攻城／單挑勝／計謀命中／殲敵）
export const UPGRADE_TASK_THRESHOLDS = { siege: 3, duelWin: 2, stratagemHit: 5, kills: 50000 };

export function getFactionSeeds(faction: Exclude<FactionId, 'neutral'>): GeneralSeed[] {
  return GENERAL_SEEDS.filter((g) => g.faction === faction);
}

export function createInitialGenerals(
  playerFaction: Exclude<FactionId, 'neutral'>,
  fairLevel10 = false,
  selectedPlayerGeneralIds: string[] = []
): General[] {
  const pickedSet = new Set(selectedPlayerGeneralIds);

  return GENERAL_SEEDS.map((seed) => {
    const level = fairLevel10 ? 10 : 1;
    const bonusLevels = level - 1;
    const stats: GeneralStats = {
      wu: Math.min(100, seed.stats.wu + bonusLevels * (seed.primaryStat === 'wu' ? 2 : 1)),
      tong: Math.min(100, seed.stats.tong + bonusLevels * (seed.primaryStat === 'tong' ? 2 : 1)),
      zhi: Math.min(100, seed.stats.zhi + bonusLevels * (seed.primaryStat === 'zhi' ? 2 : 1)),
      zheng: Math.min(100, seed.stats.zheng + bonusLevels * (seed.primaryStat === 'zheng' ? 2 : 1)),
      mei: Math.min(100, seed.stats.mei + bonusLevels * (seed.primaryStat === 'mei' ? 2 : 1)),
    };
    const maxStamina = 100 + bonusLevels * 3;
    const slots = getMaxStratagemSlots(stats.zhi);
    // 種子預設計謀不設智力門檻：開局即配好（受格數上限），否則低智武將的預設計謀 1 級就被靜默過濾
    const defaultList = (seed.defaultStratagems || []).slice(0, slots);
    for (const s of STRATAGEMS) {
      if (defaultList.length >= slots) break;
      if (!defaultList.includes(s.id) && canLearnStratagem(seed.id, stats.zhi, s.id)) {
        defaultList.push(s.id);
      }
    }

    const isPickedByPlayer =
      pickedSet.size > 0
        ? pickedSet.has(seed.id)
        : seed.faction === playerFaction && Boolean(seed.isStarter);
    const isAiOwned = seed.faction !== playerFaction;

    return {
      id: seed.id,
      name: seed.name,
      title: seed.title,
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
      owned: isPickedByPlayer || isAiOwned,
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
  // 第十六輪：統兵上限等級貢獻照 Lv30 封頂，99 級不會帶 50 萬兵
  return 30000 + Math.min(general.level - 1, 29) * 5000 + general.stats.tong * 300;
}

export function applyLevelUp(general: General): General {
  if (general.level >= 99) return general; // 第十六輪等級上限 99
  const nextLevel = general.level + 1;
  // 加點封頂 100：不超過種子資料 25–100 的尺度
  const stats: GeneralStats = {
    wu: Math.min(100, general.stats.wu + (general.primaryStat === 'wu' ? 2 : 1)),
    tong: Math.min(100, general.stats.tong + (general.primaryStat === 'tong' ? 2 : 1)),
    zhi: Math.min(100, general.stats.zhi + (general.primaryStat === 'zhi' ? 2 : 1)),
    zheng: Math.min(100, general.stats.zheng + (general.primaryStat === 'zheng' ? 2 : 1)),
    mei: Math.min(100, general.stats.mei + (general.primaryStat === 'mei' ? 2 : 1)),
  };
  const maxStamina = Math.min(250, general.maxStamina + 3); // 體力上限封頂 250
  // 官職隨等級自動晉升（Lv10 偏將軍／Lv20 征西將軍／Lv30 大將軍），不降級
  const levelRank = (nextLevel >= 30 ? 3 : nextLevel >= 20 ? 2 : nextLevel >= 10 ? 1 : 0) as 0 | 1 | 2 | 3;
  const rank = Math.max(general.rank, levelRank) as 0 | 1 | 2 | 3;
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
    rank,
    exp: Math.max(0, general.exp - general.level * 100),
    stats,
    maxStamina,
    stamina: Math.min(maxStamina, general.stamina + 3),
    equippedStratagems: equipped,
  };
}
