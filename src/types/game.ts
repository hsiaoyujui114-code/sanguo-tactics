export type FactionId = 'wei' | 'shu' | 'wu' | 'qun' | 'neutral';

export type GameMode = 'quick' | 'battle_royale';

export type CityTier = 'small' | 'medium' | 'capital';
export type NodeType = 'city' | 'pass' | 'ferry';

export type TerrainType = 'plain' | 'forest' | 'mountain' | 'water' | 'wall';

export type UnitCategory = 'infantry' | 'cavalry' | 'archer' | 'navy' | 'siege' | 'supply';
export type UnitTier = 1 | 2 | 3;

export type FormationId =
  | 'yulin'    // 魚鱗
  | 'fengshi'  // 鋒矢
  | 'heyi'     // 鶴翼
  | 'fangyuan' // 方圓
  | 'changshe' // 長蛇
  | 'yanxing'  // 雁行
  | 'zhuixing' // 錐行
  | 'bagua';   // 八卦陣

export type WeatherType = 'sunny' | 'rain' | 'wind' | 'fog' | 'winter';

export type AiPolicy = 'hold' | 'aggressive' | 'lure' | 'retreat_30';

export type StratagemTriggerCondition =
  | 'enemy_in_forest'
  | 'enemy_troops_2x'
  | 'enemy_high_wu_near'
  | 'enemy_in_water'
  | 'ally_low_hp'
  | 'enemy_clustered';

export interface StratagemTrigger {
  condition: StratagemTriggerCondition;
  stratagemId: string;
}

export interface DefensePreset {
  generalIds: string[]; // up to 3
  maxTroops: number;
  gridPositions: { generalId: string; x: number; y: number }[];
  aiPolicy: AiPolicy;
  stratagemTriggers: StratagemTrigger[]; // up to 3
  allowDuel: boolean;
}

export interface GeneralStats {
  wu: number;    // 武力
  tong: number;  // 統率
  zhi: number;   // 智力
  zheng: number; // 政治
  mei: number;   // 魅力
}

export interface GeneralTasks {
  siegesWon: number;      // 累計攻城 5 次
  duelsWon: number;       // 單挑勝 3 次
  stratagemsHit: number;  // 計謀命中 10 次
  troopsKilled: number;   // 累計殲敵 10,000 兵
  completedTasks: string[];
}

export interface General {
  id: string;
  name: string;
  faction: Exclude<FactionId, 'neutral'>;
  primaryStat: keyof GeneralStats;
  level: number;        // 1..30
  exp: number;
  rank: 0 | 1 | 2 | 3;  // 0:無 1:偏將軍(Lv10) 2:征西將軍(Lv20) 3:大將軍/軍師祭酒(Lv30)
  stats: GeneralStats;
  stamina: number;
  maxStamina: number;
  restTurns: number;    // 體力歸零強制休養回合數
  restUntilMs?: number; // 大亂鬥體力歸零強制休養時間戳
  loyalty: number;      // 0..100
  equippedStratagems: string[];
  equipment: { weapon?: string; horse?: string; book?: string };
  owned: boolean;
  isStarter?: boolean;
  priceTier?: 'common' | 'elite' | 'legend'; // 聚賢閣定價 300/600/1200
  tasks: GeneralTasks;
  capturedBy?: FactionId | null;
  cityId?: string | null; // 駐守城池
}

export interface UnitDefinition {
  id: string;
  name: string;
  tier: UnitTier;
  category: UnitCategory;
  factionRestriction?: Exclude<FactionId, 'neutral'> | 'nanman';
  costGold: number;     // per 1,000 troops
  upkeepFood: number;   // per 1,000 troops per period
  atk: number;
  def: number;
  move: number;
  rangeMin: number;
  rangeMax: number;
  traitDesc: string;
  isFireWeak?: boolean;     // 藤甲/象兵
  physicalResist?: number;  // 0.5 for 藤甲/象兵
  siegeMult?: number;       // 2.0 for siege, 1.5 for 陷陣營
  isRattanOrElephant?: boolean;
  isCavArcher?: boolean;    // 白馬義從
  isWudang?: boolean;       // 無當飛軍
  isDoubleShot?: boolean;   // 諸葛連弩兵
  isSupply?: boolean;       // 木牛流馬
  isSplashCross?: boolean;  // 霹靂車
  isTrample?: boolean;      // 南蠻象兵
  antiCavBonus?: number;    // 重甲槍盾兵 +0.2, 先登死士 +0.3
  ignoreDefRatio?: number;  // 強弩兵 0.2
}

export interface StratagemDefinition {
  id: string;
  name: string;
  zhiThreshold: 50 | 70 | 85 | 92;
  staminaCost: 8 | 12 | 18 | 25;
  range: number; // 0 = self/surround, -1 = strategic map only, 99 = global battlefield
  cooldown: number;
  scope: 'battle' | 'strategic' | 'both';
  effectDesc: string;
  signatureGenerals: string[]; // general IDs
  signatureDesc: string;
}

export interface EquipmentDefinition {
  id: string;
  name: string;
  slot: 'weapon' | 'horse' | 'book';
  costGold: number;
  statBonus: Partial<GeneralStats>;
  moveBonus?: number;
  effectDesc: string;
}

export interface MapNode {
  id: string;
  name: string;
  type: NodeType;
  tier: CityTier;
  x: number; // SVG 0..1000
  y: number; // SVG 0..600
  neighbors: string[];
  owner: FactionId;
  taxGold: number;
  taxFood: number;
  gateHp: number;
  maxGateHp: number;
  wallHp: number;
  maxWallHp: number;
  hasEmperor?: boolean;
  isCapitalTarget?: boolean; // 洛陽/長安/中央皇城
  battlefieldTheme?: 'plain' | 'river' | 'mountain' | 'siege';
  garrisonTroops: Record<string, number>; // unitId -> count (used for AI/neutral or BR defense pool)
  defensePreset: DefensePreset;
  scoutedUntilTurn?: number;
  hasTreasureBox?: boolean;
  banditTroops?: number;
}

export interface MarchOrder {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  owner: FactionId;
  generalIds: string[];
  unitId: string;
  troops: number;
  formation: FormationId;
  startTimeMs: number;
  arriveTimeMs: number;
  isFake?: boolean; // 聲東擊西
  bypassPass?: boolean; // 暗度陳倉
}

export interface BattleUnit {
  id: string;
  side: 'attacker' | 'defender';
  faction: FactionId;
  generalId: string;
  generalName: string;
  stats: GeneralStats;
  stamina: number;
  maxStamina: number;
  morale: number;
  unitId: string;
  troops: number;
  maxTroops: number;
  x: number;
  y: number;
  formation: FormationId;
  moved: boolean;
  acted: boolean;
  status: {
    confusedTurns: number;
    tauntedById: string | null;
    slowedTurns: number;
    burnTurns: number;
    chainedTurns: number;
    defDebuffTurns: number;
    defDebuffRatio: number;
    hidden: boolean;          // 伏兵
    kuroActive: boolean;      // 苦肉計
    caochuanActive: boolean;  // 草船借箭
    noRetreatTurns: number;   // 十面埋伏
    noCounterTurns: number;   // 呂蒙奇襲
    immuneControlUsed: boolean; // 白毦兵
    diluUsed: boolean;        // 的盧
  };
  cooldowns: Record<string, number>;
  equippedStratagems: string[];
  equipment: { weapon?: string; horse?: string; book?: string };
  rank: 0 | 1 | 2 | 3;
  isWallGate?: boolean;
}

export interface BattleState {
  id: string;
  mode: GameMode;
  targetNodeId: string;
  targetNodeName: string;
  isSiege: boolean;
  gridSize: 8 | 10;
  terrain: TerrainType[][]; // [y][x]
  turn: number;
  activeSide: 'attacker' | 'defender';
  weather: WeatherType;
  eastWindTurns: number; // 借東風
  gateHp: number;
  maxGateHp: number;
  wallHp: number;
  maxWallHp: number;
  units: BattleUnit[];
  selectedUnitId: string | null;
  attackerFaction: FactionId;
  defenderFaction: FactionId;
  defenderAiPolicy: AiPolicy;
  defenderAllowDuel: boolean;
  defenderTriggers: StratagemTrigger[];
  isAutoDefender: boolean;
  isAutoAttacker: boolean;
  logs: string[];
  duel: DuelState | null;
  finished: boolean;
  winner: 'attacker' | 'defender' | null;
  summary?: {
    attackerLosses: number;
    defenderLosses: number;
    capturedGeneralIds: string[];
    goldLooted: number;
  };
}

export type DuelMove = 'heavy' | 'defend' | 'ultimate' | 'trick';

export interface DuelState {
  attackerUnitId: string;
  defenderUnitId: string;
  attackerName: string;
  defenderName: string;
  attackerWu: number;
  defenderWu: number;
  attackerHp: number;
  attackerMaxHp: number;
  defenderHp: number;
  defenderMaxHp: number;
  attackerStamina: number;
  defenderStamina: number;
  attackerTrickUsed: boolean;
  defenderTrickUsed: boolean;
  attackerHasQinglong: boolean;
  defenderHasQinglong: boolean;
  round: number; // 1..5
  logs: string[];
  finished: boolean;
  winner: 'attacker' | 'defender' | 'draw' | null;
}

export interface DiplomacyRelation {
  factionA: FactionId;
  factionB: FactionId;
  status: 'war' | 'truce' | 'ally';
  untilTurn: number;
}

export interface RandomEventState {
  id: string;
  name: string;
  desc: string;
  remainingTurns: number; // or seconds in BR
}

export interface ShopSlot {
  generalId: string;
  price: number;
  sold: boolean;
}

export interface FactionEconomy {
  faction: FactionId;
  name: string;
  isPlayer: boolean;
  playerName?: string;
  gold: number;
  food: number;
  troopPool: Record<string, number>; // 全域通用兵力池
  actionPoints: number;
  maxActionPoints: number;
  kills: number;
  score: number;
  eliminated: boolean;
  inventoryEquipment: string[];
  supplyReductionActive?: boolean; // 釜底抽薪 debuff turns
  supplyDebuffTurns?: number;
}

export interface IncomingAttackAlert {
  id: string;
  nodeId: string;
  nodeName: string;
  attackerFaction: FactionId;
  attackerGeneralIds: string[];
  attackerUnitId: string;
  attackerTroops: number;
  expiresAtMs: number;
}

export type QuickMapPreset = 'standard_3k' | 'river_naval' | 'mountain_pass' | 'full_13_provinces';
export type QuickVictoryRule = 'unify' | 'capture_capital_12' | 'hold_8_turns' | 'kill_30000';
export type BrVictoryRule = 'hold_capital_5m' | 'score_30m' | 'last_survivor';

export interface RoomConfig {
  roomCode: string;
  mode: GameMode;
  maxPlayers: number;
  fillWithAi: boolean;
  playerFaction: Exclude<FactionId, 'neutral'>;
  selectedGeneralIds: string[]; // 開局自選 5 名大將
  // Quick mode options
  quickPlayersMode?: '1v2' | '2v1' | '3p';
  fairLevel10?: boolean;
  mapPreset: QuickMapPreset;
  quickVictory?: QuickVictoryRule;
  // BR options
  brVictory?: BrVictoryRule;
  newbieProtection?: boolean;
  bountyEnabled?: boolean;
  wsUrl?: string;
}
