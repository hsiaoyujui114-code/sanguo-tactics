// 第十四輪：參考其他三國戰棋的玩法概念，自己實作（不抄程式碼/美術）。
// 舌戰、六角格明確不做，維持方格戰場。
import type { FortificationKind, UnitCategory } from '../types/game';

export interface TacticDef {
  id: string; name: string; category: UnitCategory; range: number;
  staminaCost: number; cooldown: number; mult: number; desc: string;
}
export const TACTICS: Record<UnitCategory, TacticDef> = {
  infantry: { id: 'pierce', name: '突破穿刺', category: 'infantry', range: 1, staminaCost: 10, cooldown: 2, mult: 1.25, desc: '刺穿目標，目標正後方敵軍也受 60% 傷害' },
  cavalry: { id: 'charge_knock', name: '突出擊退', category: 'cavalry', range: 1, staminaCost: 10, cooldown: 2, mult: 1.3, desc: '衝撞擊退目標 1 格，撞到單位/牆再受衝撞傷' },
  archer: { id: 'volley', name: '亂射', category: 'archer', range: 3, staminaCost: 10, cooldown: 2, mult: 0.95, desc: '箭雨覆蓋目標與相鄰敵軍（相鄰受 50%）' },
  navy: { id: 'bear_hook', name: '熊手拉人', category: 'navy', range: 2, staminaCost: 10, cooldown: 2, mult: 1.05, desc: '熊手鉤住敵船拉近 1 格並造成傷害、降士氣' },
  siege: { id: 'catapult_shot', name: '投石轟擊', category: 'siege', range: 4, staminaCost: 12, cooldown: 3, mult: 1.35, desc: '巨石轟擊目標與相鄰敵軍，攻城時另傷城門城牆' },
  supply: { id: 'supply_aid', name: '糧草接濟', category: 'supply', range: 2, staminaCost: 8, cooldown: 2, mult: 0, desc: '點友軍：回兵 5%、回氣力 15、士氣 +10（目標選友軍）' },
};

export interface FortDef { kind: FortificationKind; name: string; hp: number; staminaCost: number; range: number; desc: string; icon: string }
export const FORTIFICATIONS: FortDef[] = [
  { kind: 'camp', name: '陣', hp: 3000, staminaCost: 10, range: 0, desc: '站在陣上減傷 30%', icon: '陣' },
  { kind: 'arrowTower', name: '箭樓', hp: 2500, staminaCost: 12, range: 3, desc: '回合結束自動齊射射程3內最近敵軍', icon: '箭' },
  { kind: 'catapult', name: '投石台', hp: 2500, staminaCost: 14, range: 4, desc: '回合結束轟擊射程4內敵軍與相鄰敵軍', icon: '石' },
  { kind: 'drum', name: '鼓樂台', hp: 2000, staminaCost: 10, range: 2, desc: '回合結束周圍2格友軍士氣+5、氣力+5', icon: '鼓' },
  { kind: 'earthwork', name: '土壘', hp: 5000, staminaCost: 10, range: 0, desc: '站在土壘上減傷 40%，耐久高', icon: '壘' },
  { kind: 'fireball', name: '埋火球', hp: 1000, staminaCost: 10, range: 1, desc: '敵軍靠近/踩上時引爆範圍傷害並點燃火焰地形', icon: '火' },
  { kind: 'ladder', name: '雲梯', hp: 2000, staminaCost: 12, range: 1, desc: '回合結束攀城：城牆 -2500、城門 -1000（攻城限定效果）', icon: '梯' },
  { kind: 'tunnel', name: '地道', hp: 1800, staminaCost: 14, range: 1, desc: '回合結束挖地道：城門 -3000（攻城限定效果）', icon: '道' },
  { kind: 'trench', name: '壕溝', hp: 4000, staminaCost: 10, range: 0, desc: '站在壕溝上減傷 35%', icon: '溝' },
  { kind: 'fireCamp', name: '火燒營', hp: 1500, staminaCost: 12, range: 1, desc: '回合結束點燃相鄰敵軍（灼燒＋傷害）並留下火焰格', icon: '營' },
];
export const FORT_MAP: Record<string, FortDef> = Object.fromEntries(FORTIFICATIONS.map((f) => [f.kind, f]));

export interface TechDef { id: string; name: string; maxLevel: number; baseCost: number; desc: string }
export const TECHS: TechDef[] = [
  { id: 'infantry_atk', name: '步兵鍛造', maxLevel: 3, baseCost: 100, desc: '全軍攻擊 +4%/級（步兵再 +2%）' },
  { id: 'cavalry_atk', name: '騎兵突擊', maxLevel: 3, baseCost: 100, desc: '全軍攻擊 +4%/級（騎兵再 +2%）' },
  { id: 'archer_atk', name: '弓弩改良', maxLevel: 3, baseCost: 100, desc: '全軍攻擊 +4%/級（弓兵再 +2%）' },
  { id: 'armor', name: '鎧甲強化', maxLevel: 3, baseCost: 100, desc: '全軍受傷 -4%/級' },
  { id: 'logistics', name: '糧道整備', maxLevel: 3, baseCost: 80, desc: '港口/糧道回兵回氣 +50%/級，斷糧損失減半（1級起）' },
  { id: 'fortify', name: '工事學', maxLevel: 3, baseCost: 80, desc: '工事耐久與自動齊射傷害 +25%/級' },
];
export const techCost = (def: TechDef, level: number) => def.baseCost * (level + 1);
export const techAttackMult = (levels: Record<string, number> | undefined, category?: string) => {
  if (!levels) return 1;
  let m = 1 + 0.04 * ((levels.infantry_atk || 0) + (levels.cavalry_atk || 0) + (levels.archer_atk || 0));
  if (category === 'infantry') m += 0.02 * (levels.infantry_atk || 0);
  if (category === 'cavalry') m += 0.02 * (levels.cavalry_atk || 0);
  if (category === 'archer') m += 0.02 * (levels.archer_atk || 0);
  return m;
};
export const techDefenseMult = (levels: Record<string, number> | undefined) =>
  1 - 0.04 * (levels?.armor || 0);

export const STATUS_INFO = [
  { name: '混亂', desc: '該回合不能行動（既有）' },
  { name: '負傷', desc: '單挑/戰法重創後攻防下降、每回合扣氣力' },
  { name: '威風', desc: '單挑獲勝/擊破敵軍後攻防上升，周圍敵軍士氣受壓' },
  { name: '伏兵', desc: '隱入樹林山地，敵軍靠近觸發突襲並混亂（既有）' },
];
