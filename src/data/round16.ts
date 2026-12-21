// 第十六輪資料：我軍等級選擇、消耗道具、繳獲（學玩法想法，數值本遊戲自訂）。
import type { ArmyLevelMode } from '../types/game';

export const ARMY_LEVEL_MODES: { id: ArmyLevelMode; name: string; desc: string }[] = [
  { id: 'original', name: '原作等級', desc: '照原本開局等級（Lv1；勾公平競技則全員 Lv10），敵軍不變。' },
  { id: 'catch_up', name: '追上最高', desc: '我軍全員升到目前全場最高等級（開局至少 Lv10），敵軍不變。' },
  { id: 'level99', name: '全軍 99 級', desc: '我軍全員 Lv99 碾壓爽玩，敵軍不變。等級加成：武／統／智額外 +29（每級約 +0.3、上限 +29），計謀學習門檻全開，統兵上限照 Lv30 封頂計算。' },
];

export interface BattleItemDef {
  id: string;
  name: string;
  icon: string;
  price: number;
  desc: string;
}

export const BATTLE_ITEMS: BattleItemDef[] = [
  { id: 'herb', name: '回春草', icon: '🌿', price: 120, desc: '恢復本隊 15% 最大兵力（不超過開戰兵力），用掉本回合行動。' },
  { id: 'wine', name: '壯行酒', icon: '🍶', price: 80, desc: '體力 +30、士氣 +10，用掉本回合行動。' },
  { id: 'clear', name: '清心丹', icon: '💊', price: 100, desc: '解除混亂與灼燒，用掉本回合行動。' },
];
export const BATTLE_ITEM_MAP: Record<string, BattleItemDef> = Object.fromEntries(
  BATTLE_ITEMS.map((i) => [i.id, i])
);
/** 開局配給（每勢力）：回春草 3、壯行酒 2、清心丹 2；商店可再買。 */
export const STARTING_ITEMS: Record<string, number> = { herb: 3, wine: 2, clear: 2 };

/** 等級戰鬥加成：武／統／智各 +(level-1)*0.3 四捨五入，上限 +29（Lv99）。 */
export function levelStatBonus(level: number): number {
  return Math.min(29, Math.round(Math.max(0, level - 1) * 0.3));
}
