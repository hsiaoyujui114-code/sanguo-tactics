// 第八輪：網路下載武將頭像清單（74 位，圖片以 base64 data URL 寫在 portraitImages.ts，
// 因 GitHub connector 不能推二進位 JPG；來源與授權見 public/portraits/SOURCES.md：
// Wikimedia Commons 公有領域／CC0／CC BY-SA）。原圖保留在草稿區 public/portraits/，不依賴它顯示。
// 18 位無自由授權圖（樂進、李典、程昱、郝昭、滿寵、黃月英、凌統、徐盛、程普、
// 韓當、朱桓、華雄、高順、紀靈、祝融、孟優、兀突骨、許攸）不在清單內，顯示原 SVG 備用。
import { PORTRAIT_IMAGES } from './portraitImages';

export const PORTRAIT_GENERAL_IDS: ReadonlySet<string> = new Set([
  'caocao',
  'caohong',
  'caoren',
  'caozhang',
  'chengong',
  'daqiao',
  'dengai',
  'dianwei',
  'diaochan',
  'dingfeng',
  'dongzhuo',
  'fazheng',
  'ganning',
  'gongsunzan',
  'guanping',
  'guanxing',
  'guanyu',
  'guojia',
  'huanggai',
  'huangzhong',
  'jiangwei',
  'jianyong',
  'jiaxu',
  'jushou',
  'liaohua',
  'liubei',
  'lukang',
  'lumeng',
  'lusu',
  'luxun',
  'lvbu',
  'machao',
  'madai',
  'masu',
  'mateng',
  'menghuo',
  'mizhu',
  'pangde',
  'pangtong',
  'shamoke',
  'simayi',
  'sunce',
  'sunjian',
  'sunquan',
  'taishici',
  'tianfeng',
  'wangping',
  'wangyun',
  'weiyan',
  'wenchou',
  'xiahoudun',
  'xiahouyuan',
  'xiaoqiao',
  'xuchu',
  'xuhuang',
  'xunyou',
  'xunyu',
  'xushu',
  'yanliang',
  'yuanshao',
  'yujin',
  'zhangbao',
  'zhangfei',
  'zhanghe',
  'zhangjiao',
  'zhangliao',
  'zhangren',
  'zhangzhao',
  'zhaoyun',
  'zhonghui',
  'zhoucang',
  'zhoutai',
  'zhouyu',
  'zhugeliang',
]);

export function hasPortrait(generalId: string): boolean {
  return PORTRAIT_GENERAL_IDS.has(generalId) && !!PORTRAIT_IMAGES[generalId];
}

/** 頭像圖片 data URL（160x160 JPEG，離線可顯示、不依賴外連或二進位檔推送）。 */
export function portraitUrl(generalId: string): string {
  return PORTRAIT_IMAGES[generalId] || '';
}
