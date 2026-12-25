export type FactionId = 'wei' | 'shu' | 'wu' | 'qun' | 'nanman' | 'neutral';

export type GameMode = 'quick' | 'battle_royale';
// 第七輪
export type Difficulty = 'easy' | 'normal' | 'hard';
// 第十六輪我軍等級選擇
export type ArmyLevelMode = 'original' | 'catch_up' | 'level99';
// 第十八輪快速遊玩（不同機連線／AI 補位）
export type QuickPlayTeamSize = 1 | 2;
export type QuickBattleKind = 'siege' | 'field' | 'naval';
export type QuickMapSize = 'small' | 'standard';
export interface QuickLoadoutSlot {
  generalId: string;
  unitId: string;
  weaponId?: string;
  horseId?: string;
  bookId?: string;
}
export interface QuickPlayConfig {
  teamSize: QuickPlayTeamSize;
  battleKind: QuickBattleKind;
  mapSize: QuickMapSize;
  maxTurns: number;
  playerFaction: Exclude<FactionId, 'neutral'>;
  enemyFaction: Exclude<FactionId, 'neutral'>;
  loadout: QuickLoadoutSlot[];
  items: Record<string, number>;
  opponent: 'ai' | 'online';
  playerName?: string;
  roomCode?: string;
  onlineUid?: string;
  onlineSide?: 'attacker' | 'defender';
  opponentName?: string;
  /** 連線房主建立、Firestore 同步來的開局戰場（客人直接用同一份）。 */
  initialBattle?: BattleState;
  /** 連線房間各玩家配裝（房主開局組隊用）。 */
  onlinePlayers?: { uid: string; name: string; side: 'attacker' | 'defender'; slot: number; faction: Exclude<FactionId, 'neutral'>; loadout: QuickLoadoutSlot[]; items: Record<string, number> }[];
}
// 第十一輪新增：黃巾之亂 huangjin／董卓討伐 dongzhuo／荊州爭奪 jingzhou／北伐後期 beifa
export type ScenarioId =
  | 'guandu'
  | 'chibi'
  | 'yiling'
  | 'wuzhangyuan'
  | 'huangjin'
  | 'dongzhuo'
  | 'jingzhou'
  | 'beifa';
export type BuildingId = 'barracks' | 'farm' | 'market' | 'arrowTower' | 'wall';
export type CityBuildings = Partial<Record<BuildingId, number>>;

export type CityTier = 'small' | 'medium' | 'capital' | 'famous'; // famous: 名城（高於 capital，如洛陽／長安）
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
  siegesWon: number;      // 累計攻城（任務門檻見 UPGRADE_TASK_THRESHOLDS.siege）
  duelsWon: number;       // 單挑勝（任務門檻見 UPGRADE_TASK_THRESHOLDS.duelWin）
  stratagemsHit: number;  // 計謀命中（任務門檻見 UPGRADE_TASK_THRESHOLDS.stratagemHit）
  troopsKilled: number;   // 累計殲敵（任務門檻見 UPGRADE_TASK_THRESHOLDS.kills）
  completedTasks: string[];
}

export interface General {
  id: string;
  name: string;
  title?: string; // 稱號（如曹操「魏武帝」）
  faction: Exclude<FactionId, 'neutral'>;
  primaryStat: keyof GeneralStats;
  level: number;        // 1..99（第十六輪全軍99級；官職仍 Lv30 封頂）
  exp: number;
  rank: 0 | 1 | 2 | 3;  // 0:無 1:偏將軍(Lv10) 2:征西將軍(Lv20) 3:大將軍/軍師祭酒(Lv30)
  stats: GeneralStats;
  stamina: number;
  maxStamina: number;
  restTurns: number;    // 體力歸零強制休養回合數
  restUntilMs?: number; // 大亂鬥體力歸零強制休養時間戳
  loyalty: number;      // 0..100
  equippedStratagems: string[];
  equipment: { weapon?: string; horse?: string; book?: string; treasure?: string };
  owned: boolean;
  isStarter?: boolean;
  priceTier?: 'common' | 'elite' | 'legend'; // 聚賢閣定價 300/600/1200
  tasks: GeneralTasks;
  capturedBy?: FactionId | null;
  growthMoveBonus?: number; // 第十九輪養成疾行技能移動加成
  customDeed?: string; // 第七輪自創武將事蹟
  customColor?: string; // 第七輪自創武將頭像配色
  cityId?: string | null; // 駐守城池（第五輪：武將同一時間只能在一個地方）
  // 第五輪：調度中（行軍前往另一城）。行軍中不能出征、不能被選去別處打仗。
  transfer?: {
    fromCityId: string;
    toCityId: string;
    path: string[]; // 經過的城池 id（含起點、終點）
    arriveTurn?: number | null; // 快速遊戲：抵達回合
    arriveAtMs?: number | null; // 大亂鬥：抵達時間戳
    unitId?: string; // 隨行調動的兵種
    troops?: number; // 隨行調動的兵力（出發城已扣，抵達才加進目的城）
  } | null;
}

// 第五輪：武將調度單（存檔用，與 General.transfer 同型）
export interface GeneralTransfer {
  generalId: string;
  fromCityId: string;
  toCityId: string;
  path: string[];
  arriveTurn?: number | null;
  arriveAtMs?: number | null;
  unitId?: string;
  troops?: number;
}

export interface UnitDefinition {
  id: string;
  name: string;
  tier: UnitTier;
  category: UnitCategory;
  factionRestriction?: Exclude<FactionId, 'neutral'> | 'nanman';
  costGold: number;     // 每 1,000 兵的造價（第五輪一次招 1萬＝造價 ×10）
  upkeepFood: number;   // 每 1,000 兵每期的糧耗（第五輪：維護按萬算，公式見 App）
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
  noAttack?: boolean;       // true: 補給單位，不可攻擊（木牛流馬）
  critBonus?: number;       // 暴擊率加成（無當飛軍 0.2）
  fireTakenMult?: number;   // 受到火攻傷害倍率（藤甲兵 2.0）
  meleeResist?: number;     // 近戰減傷比例（短弓兵 0.3、丹陽兵 0.15）
  moraleDebuffOnHit?: number; // 命中時降敵士氣（虎豹騎 10）
  lootGoldOnHit?: number;   // 命中時掠奪金幣（錦帆水軍 50）
  auraMoraleDebuff?: number; // 周圍敵軍士氣降低（西涼鐵騎 12）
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

export type EquipmentSlot = 'weapon' | 'horse' | 'book' | 'treasure'; // treasure: 傳國玉璽專用欄

export interface EquipmentDefinition {
  id: string;
  name: string;
  slot: EquipmentSlot;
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
  scoutedUntilMs?: number; // 大亂鬥偵察到期時間戳
  hasTreasureBox?: boolean;
  banditTroops?: number;
  buildings?: CityBuildings; // 第七輪城池建設等級（存檔保存）
}

// 第十輪進攻選擇：每位大將自己選的兵種與兵力，戰場單位一一對應
export interface MarchAssignment {
  generalId: string;
  unitId: string;
  troops: number;
  formation?: FormationId;
  deputyGeneralId?: string; // 第十四輪副將
  altUnitId?: string; // 第十四輪副兵裝（戰場可切換）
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
  supplyCut?: boolean; // 第七輪糧道被劫
  distance?: number; // 第七輪糧道距離（段數）
  bypassPass?: boolean; // 暗度陳倉
  assignments?: MarchAssignment[]; // 第十輪：逐將部隊（有值時抵達開戰照此出兵，不平分）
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
  movedTiles: number; // 本回合實際移動格數（鐵騎衝鋒加成用）
  acted: boolean;
  // 第六輪：變陣不佔攻擊行動，但每回合只能變一次（本回合已變過陣就不能再變）
  formationChanged: boolean;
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
    woundedTurns?: number; // 第十四輪負傷：攻防下降
    aweTurns?: number; // 第十四輪威風：攻防上升、敵士氣受壓
  };
  deputy?: { generalId: string; name: string; stats: GeneralStats }; // 第十四輪副將
  altUnitId?: string; // 第十四輪副兵裝
  extraMoveTiles?: number; // 第十四輪強行急行軍 +3
  baseExtraMoveTiles?: number; // 第十九輪養成移動加成（每回合保留）
  forcedMarchUsed?: boolean;
  tacticCooldownTurns?: number; // 第十四輪兵種戰法冷卻
  unitSwitchedTurn?: number;
  cooldowns: Record<string, number>;
  equippedStratagems: string[];
  equipment: { weapon?: string; horse?: string; book?: string };
  rank: 0 | 1 | 2 | 3;
  level?: number; // 第十六輪武將等級（戰鬥加成用，舊存檔可缺＝1）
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
  elevation: number[][]; // 第五輪：每格高度 0 低地／1 平地／2 高地（[y][x]，與 terrain 對齊）
  sallyUsed: boolean; // 第五輪：本場守軍是否已出城迎擊過（每場限一次集體出城）
  // 第十輪：全體攻擊（全軍總攻）每方上次施放的戰鬥回合，冷卻 3 回合（舊存檔／舊測試可缺）
  lastAllOutAttackTurn?: Partial<Record<'attacker' | 'defender', number>>;
  // 第十輪：部分攻擊（勾選一部分武將合擊）每方上次施放回合，每回合限 1 次
  lastPartialAttackTurn?: Partial<Record<'attacker' | 'defender', number>>;
  // 第六輪：圍攻——同一座城同時被幾個不同方向／出發城進攻（1 = 單面，2+ = 圍攻）
  encirclementSides: number;
  encirclementMult: number; // 圍攻傷害倍率（1 + 0.1 × (面數 − 1)，上限 1.3）
  surrenderedGeneralIds: string[]; // 第六輪：勸降成功、當場投降的武將（戰後必定俘虜，不經隨機判定）
  windDirection?: 'east' | 'west' | 'calm'; // 第七輪水戰風向
  siegeEngineId?: string; // 第十一輪攻城器械（進攻選擇時選，戰鬥中施放一次）
  shipTypeId?: string; // 第十一輪船種（水戰進攻選擇時選）
  siegeEngineUsed?: boolean;
  fireShipUsed?: boolean;
  isNaval?: boolean; // 第七輪水戰（河川主題）
  replaySteps?: unknown[]; // 第七輪完整回放步驟（型別見 utils/round7 ReplayStep）
  turn: number;
  activeSide: 'attacker' | 'defender';
  weather: WeatherType;
  prevWeather?: WeatherType; // 借東風前天氣，東風結束時還原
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
  stratagemHitsByGeneral: Record<string, number>; // 計謀命中計數（按施放武將 id），供雙軌升級任務軌計數
  duelWinsByGeneral: Record<string, number>; // 單挑勝計數（按獲勝武將 id），供雙軌升級任務軌計數
  originNodeId?: string; // 出征出發城 id：戰敗時生還者歸隊用（未出征／計謀突襲時為空）
  // 第十四輪
  fortifications?: Fortification[];
  fireTiles?: { x: number; y: number; turns: number; side: 'attacker' | 'defender' }[];
  fireShips?: { id: string; x: number; y: number; side: 'attacker' | 'defender'; turns: number }[];
  tpEarned?: Partial<Record<'attacker' | 'defender', number>>;
  items?: Partial<Record<'attacker' | 'defender', Record<string, number>>>; // 第十六輪消耗道具背包（每方）
  techLevels?: Partial<Record<'attacker' | 'defender', Record<string, number>>>;
  twoPlayerLocal?: boolean;
  quickPlay?: { teamSize: QuickPlayTeamSize; battleKind: QuickBattleKind; mapSize: QuickMapSize; maxTurns: number; playerSide: 'attacker' | 'defender'; onlineRoomCode?: string; onlineUid?: string };
  hasPort?: boolean;
  night?: boolean; // 第十九輪夜戰（遠程-20%、伏兵+30%）
  chatMessages?: { from: string; text: string; at: number }[]; // 第十九輪房間聊天（隨戰場快照同步）
  supplyCutSides?: Partial<Record<'attacker' | 'defender', boolean>>;
  duel: DuelState | null;
  finished: boolean;
  winner: 'attacker' | 'defender' | 'draw' | null;
  summary?: {
    attackerLosses: number;
    defenderLosses: number;
    capturedGeneralIds: string[];
    goldLooted: number;
    lootEquipmentId?: string; // 第十六輪繳獲裝備
    lootEquipmentName?: string;
    lootFromGeneralName?: string;
  };
}

export type DuelMove = 'heavy' | 'defend' | 'counter' | 'ultimate' | 'trick';

export type FortificationKind = 'camp' | 'arrowTower' | 'catapult' | 'drum' | 'earthwork' | 'fireball'
  | 'ladder' | 'tunnel' | 'trench' | 'fireCamp'; // 第十九輪攻城工事：雲梯／地道／壕溝／火燒營
export interface Fortification { id: string; kind: FortificationKind; side: 'attacker' | 'defender'; x: number; y: number; hp: number; maxHp: number; builtBy: string; }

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
  attackerFightingSpirit?: number; // 第十四輪鬥志
  defenderFightingSpirit?: number;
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
  untilMs?: number; // 大亂鬥停戰／同盟到期時間戳
}

// 俘虜處置：recruit 招降入隊／release 釋放／execute 處決（資料表，UI 與接線由介面組做）
export type PrisonerDisposition = 'recruit' | 'release' | 'execute';

// 持有天子所在城（洛陽）的加成：稅收 ×1.2、駐軍士氣 +5
export const EMPEROR_HOLDER_BONUS = { taxMult: 1.2, moraleBonus: 5 };

// 外交關係效果：停戰期間 AI 不可進攻對方（blocksAttackTurns）；同盟每回合貿易 +100 金
export const DIPLOMACY_EFFECTS = { truce: { blocksAttackTurns: true }, ally: { tradeBonus: 100 } };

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
  reputation?: number; // 第七輪名聲 0..100（背叛/處斬下降，聯姻/釋放上升）
  tp?: number; // 第十四輪 TP（戰鬥/佔城賺取，研發科技）
  techLevels?: Record<string, number>; // 第十四輪科技等級
  items?: Record<string, number>; // 第十六輪消耗道具背包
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
  fromNodeId?: string; // 敵軍出發城：接管防禦開戰時帶回，戰敗生還者歸隊用
  attackerAssignments?: MarchAssignment[]; // 第十輪：攻方逐將部隊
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
  fairLevel10?: boolean;
  mapPreset: QuickMapPreset;
  quickVictory?: QuickVictoryRule;
  // BR options
  brVictory?: BrVictoryRule;
  newbieProtection?: boolean;
  bountyEnabled?: boolean;
  wsUrl?: string;
  difficulty?: Difficulty; // 第七輪 AI 難度
  scenarioId?: ScenarioId | null; // 第七輪歷史戰役
  scenarioObjective?: string;
  scenarioTargetCityIds?: string[]; // 第八輪：依玩家勢力調整後的劇本目標城
  useCustomMap?: boolean; // 第七輪自創地圖
  useCustomGeneral?: boolean; // 第七輪自創武將加入開局
  storyMode?: boolean; // 第十一輪劇情模式（開局對話選擇影響金糧名聲士氣）
  twoPlayerLocal?: boolean; // 第十四輪雙人同機：2P 操作守方
  armyLevelMode?: ArmyLevelMode; // 第十六輪我軍等級選擇
  quickExperience?: boolean; // 第十六輪快速體驗跳關：開局直接進戰役戰場
  quickPlay?: QuickPlayConfig; // 第十八輪快速遊玩 1對1/2對2
  customBattleMap?: { name: string; size: 8 | 10; terrain: TerrainType[][]; weather: WeatherType; night: boolean }; // 第十九輪隨機/編輯地圖
}
