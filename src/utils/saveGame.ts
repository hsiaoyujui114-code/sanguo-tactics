// 第四輪：存檔／讀檔（localStorage，不用伺服器）。
// 原本關掉頁面進度就沒了；現在快速遊戲／大亂鬥都能存 3 個手動檔＋1 個自動檔，
// 回大廳再開可以繼續玩。存的是整局狀態：設定、城池、武將、經濟、回合、天氣、行軍、商店。

import type {
  FactionEconomy,
  FactionId,
  GameMode,
  General,
  MapNode,
  MarchOrder,
  RoomConfig,
  DiplomacyRelation,
  ShopSlot,
  WeatherType,
} from '../types/game';

export interface SaveData {
  version: 1;
  savedAt: number;
  config: RoomConfig;
  nodes: MapNode[];
  generals: General[];
  economies: Record<FactionId, FactionEconomy>;
  turn: number;
  weather: WeatherType;
  marches: MarchOrder[];
  shopSlots: ShopSlot[];
  gachaPity: number;
  logs: string[];
  relations?: DiplomacyRelation[]; // 第七輪外交狀態（含建築在 nodes、名聲在 economies 一併保存）
}

export interface SaveSlotInfo {
  id: string;
  label: string;
  savedAt: number;
  mode: GameMode;
  turn: number;
  faction: FactionId;
  cities: number;
  gold: number;
}

export const SAVE_SLOTS = [
  { id: 'slot1', label: '存檔 1' },
  { id: 'slot2', label: '存檔 2' },
  { id: 'slot3', label: '存檔 3' },
];

const KEY_PREFIX = 'sanguo_save_v1_';
const AUTOSAVE_KEY = 'sanguo_autosave_v1';

function keyOf(slotId: string): string {
  return slotId === 'autosave' ? AUTOSAVE_KEY : `${KEY_PREFIX}${slotId}`;
}

export function saveGame(slotId: string, data: SaveData): boolean {
  try {
    localStorage.setItem(keyOf(slotId), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function loadSave(slotId: string): SaveData | null {
  try {
    const raw = localStorage.getItem(keyOf(slotId));
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    if (!data || data.version !== 1 || !data.config || !Array.isArray(data.nodes)) return null;
    return data;
  } catch {
    return null;
  }
}

export function deleteSave(slotId: string): void {
  try {
    localStorage.removeItem(keyOf(slotId));
  } catch {
    // 忽略
  }
}

export function listSaves(): SaveSlotInfo[] {
  const out: SaveSlotInfo[] = [];
  for (const slot of [...SAVE_SLOTS, { id: 'autosave', label: '自動存檔' }]) {
    const data = loadSave(slot.id);
    if (!data) continue;
    out.push({
      id: slot.id,
      label: slot.label,
      savedAt: data.savedAt,
      mode: data.config.mode,
      turn: data.turn,
      faction: data.config.playerFaction,
      cities: data.nodes.filter((n) => n.owner === data.config.playerFaction).length,
      gold: data.economies[data.config.playerFaction]?.gold ?? 0,
    });
  }
  return out;
}

export function buildSaveData(args: {
  config: RoomConfig;
  nodes: MapNode[];
  generals: General[];
  economies: Record<FactionId, FactionEconomy>;
  turn: number;
  weather: WeatherType;
  marches: MarchOrder[];
  shopSlots: ShopSlot[];
  gachaPity: number;
  logs: string[];
  relations?: DiplomacyRelation[]; // 第七輪外交狀態（含建築在 nodes、名聲在 economies 一併保存）
}): SaveData {
  return { version: 1, savedAt: Date.now(), ...args };
}
