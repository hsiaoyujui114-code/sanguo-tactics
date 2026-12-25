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
  BattleState,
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
  battle?: BattleState | null; // 第十六輪即時存檔：戰鬥中存讀，讀回同一戰場
  selectedNodeId?: string | null; // 第十七輪：存檔當下大地圖選中城，讀檔還原（舊存檔沒有此欄位）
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
    return normalizeSave(data);
  } catch {
    return null;
  }
}

// 舊存檔相容：後來新增的欄位（buildings、cityId/transfer、reputation、
// difficulty 等）在舊存檔裡不存在，讀進來先補預設值，缺欄位不要讓遊戲白屏。
export function normalizeSave(data: SaveData): SaveData {
  const nodes = (data.nodes || []).map((n) => ({
    ...n,
    neighbors: Array.isArray(n.neighbors) ? n.neighbors : [],
    garrisonTroops: n.garrisonTroops && typeof n.garrisonTroops === 'object' ? n.garrisonTroops : {},
    defensePreset: n.defensePreset || {
      generalIds: [],
      maxTroops: 50000,
      gridPositions: [],
      aiPolicy: 'hold' as const,
      stratagemTriggers: [],
      allowDuel: true,
    },
    buildings: n.buildings || {},
    gateHp: n.gateHp ?? n.maxGateHp ?? 0,
    maxGateHp: n.maxGateHp ?? n.gateHp ?? 0,
    wallHp: n.wallHp ?? n.maxWallHp ?? 0,
    maxWallHp: n.maxWallHp ?? n.wallHp ?? 0,
  }));
  const generals = (Array.isArray(data.generals) ? data.generals : []).map((g) => ({
    ...g,
    level: g.level ?? 1,
    exp: g.exp ?? 0,
    rank: g.rank ?? 0,
    stamina: g.stamina ?? 100,
    maxStamina: g.maxStamina ?? 100,
    restTurns: g.restTurns ?? 0,
    loyalty: g.loyalty ?? 80,
    equippedStratagems: Array.isArray(g.equippedStratagems) ? g.equippedStratagems : [],
    equipment: g.equipment || {},
    owned: Boolean(g.owned),
    tasks: g.tasks || { siegesWon: 0, duelsWon: 0, stratagemsHit: 0, troopsKilled: 0, completedTasks: [] },
    cityId: g.cityId ?? null,
    transfer: g.transfer ?? null,
  }));
  const economies = { ...(data.economies || {}) } as Record<FactionId, FactionEconomy>;
  for (const key of Object.keys(economies) as FactionId[]) {
    const e = economies[key];
    if (!e) continue;
    economies[key] = {
      ...e,
      gold: e.gold ?? 0,
      food: e.food ?? 0,
      troopPool: e.troopPool && typeof e.troopPool === 'object' ? e.troopPool : {},
      actionPoints: e.actionPoints ?? 3,
      maxActionPoints: e.maxActionPoints ?? 3,
      kills: e.kills ?? 0,
      score: e.score ?? 0,
      eliminated: Boolean(e.eliminated),
      inventoryEquipment: Array.isArray(e.inventoryEquipment) ? e.inventoryEquipment : [],
      items: e.items && typeof e.items === 'object' ? e.items : {},
      reputation: e.reputation ?? 70,
    };
  }
  return {
    ...data,
    savedAt: data.savedAt ?? Date.now(),
    config: {
      ...data.config,
      selectedGeneralIds: Array.isArray(data.config.selectedGeneralIds) ? data.config.selectedGeneralIds : [],
      difficulty: data.config.difficulty ?? 'normal',
      scenarioId: data.config.scenarioId ?? null,
    },
    nodes,
    generals,
    economies,
    turn: data.turn ?? 1,
    weather: data.weather || 'sunny',
    marches: Array.isArray(data.marches) ? data.marches : [],
    shopSlots: Array.isArray(data.shopSlots) ? data.shopSlots : [],
    gachaPity: data.gachaPity ?? 0,
    logs: Array.isArray(data.logs) ? data.logs : [],
    relations: Array.isArray(data.relations) ? data.relations : [],
    battle: data.battle && Array.isArray(data.battle.units) ? data.battle : null,
    selectedNodeId: typeof data.selectedNodeId === 'string' ? data.selectedNodeId : null,
  };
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
  battle?: BattleState | null; // 第十六輪即時存檔：戰鬥中存讀，讀回同一戰場
  selectedNodeId?: string | null; // 第十七輪：存檔當下大地圖選中城
}): SaveData {
  return { version: 1, savedAt: Date.now(), ...args };
}
