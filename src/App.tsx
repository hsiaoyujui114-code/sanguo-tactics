import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AttackSetupModal } from './components/AttackSetupModal';
import { BattleBoard } from './components/BattleBoard';
import { HowToPlayModal } from './components/HowToPlayModal';
import { StorySceneModal } from './components/StorySceneModal';
import { buildCityDefenders, buildDispatchWithReserveAssignments, findAttackPath, reachableAttackOrigins, reachableAttackTargets, validateAttackAssignments, type AttackAssignment } from './utils/attackSetup';
import { applyArmyLevelMode } from './utils/round16';
import { planQuickExperience } from './utils/round17';
import { STARTING_ITEMS, BATTLE_ITEM_MAP } from './data/round16';
import { ensurePlayerStartingGarrison } from './utils/startingGarrison';
import { DefensePresetModal } from './components/DefensePresetModal';
import { DiplomacyPanel } from './components/DiplomacyPanel';
import { GeneralsPanel } from './components/GeneralsPanel';
import { Lobby } from './components/Lobby';
import { RecruitAndShopPanel } from './components/RecruitAndShopPanel';
import { SaveLoadModal } from './components/SaveLoadModal';
import { StatsModal } from './components/StatsModal';
import { StrategicMap } from './components/StrategicMap';
import { TutorialModal } from './components/TutorialModal';
import { FIRST_GAME_GUIDE_STEPS, markFirstGuideDone, shouldShowFirstGuide } from './utils/onboarding';
import { Round7Panel } from './components/Round7Panel';
import { ReplayViewer } from './components/ReplayViewer';
import { chooseAiMarch, chooseAiReinforce, encirclementSidesFor, garrisonTotal, pickAiUnitId, pickBestAiGenerals, quickEncirclementSides } from './utils/ai';
import { formatTroops, formatTroopsWithUnit } from './utils/format';
import { findCityPath, generalMarchBlockReason, nearestOwnedCityId, settleTransfers, transferSeconds, transferTurns } from './utils/transfer';
import { buildSaveData, deleteSave, listSaves, loadSave, saveGame, type SaveSlotInfo } from './utils/saveGame';
import { isBgmEnabled, isBgmPlaying, isSoundEnabled, playSound, setBgmEnabled, setBgmScene, setSoundEnabled, unlockAudioAndBgm } from './utils/sound';
import { Round19Panel } from './components/Round19Panel';
import { addGrowthExp, evaluateDiplomacy, internalAction, loadProfile, prisonerActionResult, recordBattleRecords, recordSeasonResult, saveProfile, skillBonuses, vibrateDevice, type CustomBattleMap, type DiplomacyAction, type InternalAction, type PrisonerAction } from './utils/round19';
import { BUILDINGS, SCENARIOS } from './data/round7';
import { allyHelpDecision, applyCustomMap, applyScenario, buildingCost, buildingEffects, canBuildBuilding, customGeneralToGeneral, difficultyParams, evaluateAchievements, loadAchievements, mergeAchievementProgress, loadCustomGeneral, loadCustomMap, loyaltyDrift, makeReplaySteps, marriageAllianceEffect, prisonerOutcome, recruitBlockReason, reputationAfterBetrayal, rollRound7Event, saveAchievements, shouldDefect, supplyStatus, tributeCost, type ReplayStep } from './utils/round7';
import { cloudStatusText, downloadSaveFromCloud, uploadSaveToCloud } from './utils/cloudSave';
import { STORY_CHAPTERS, SIEGE_ENGINES, SEASON_NAMES } from './data/round11';
import { TECHS, techCost } from './data/round14';
import { applyStoryChoice, seasonForTurn, seasonEffects, hardAiBattleDecision } from './utils/round11';
import { loadUiSettings, applyUiSettings } from './utils/uiSettings';
import { addLocalScore, submitCloudScore, submitQuickPlayScore } from './utils/leaderboard';
import { cfAddRecord } from './utils/cloudflareLeaderboard';
import { createQuickPlayBattle, opponentPresence, quickPlayScore } from './utils/round18';
import { heartbeatRoom, leaveOnlineRoom, publishRoomBattle, subscribeOnlineRoom } from './utils/firebaseOnline';
import { shouldApplySeq } from './utils/multiplayer';
import { listBattleReports, loadStats, recordBattleReport, recordBattleResult, recordGameResult, clearStats, type BattleReport, type CareerStats } from './utils/stats';
import { EQUIPMENT_LIST, RANDOM_EVENT_TEMPLATES, WEATHER_INFO } from './data/equipment';
import {
  applyLevelUp,
  createInitialGenerals,
  getCommandCap,
  getShopPrice,
  UPGRADE_TASK_THRESHOLDS,
} from './data/generals';
import { createMapNodes, FACTION_META } from './data/maps';
import { canLearnStratagem, getMaxStratagemSlots } from './data/stratagems';
import { UNIT_MAP } from './data/units';
import { addBattleReinforcements, BattleArmyMember, createBattleState, resolveFullAutoBattle, runAiBattleTurn } from './engine/battleEngine';
import {
  BattleState,
  DefensePreset,
  DIPLOMACY_EFFECTS,
  DiplomacyRelation,
  EMPEROR_HOLDER_BONUS,
  FactionEconomy,
  FactionId,
  FormationId,
  General,
  IncomingAttackAlert,
  MapNode,
  MarchAssignment,
  MarchOrder,
  RandomEventState,
  RoomConfig,
  ShopSlot,
  WeatherType,
} from './types/game';

const WEATHERS: WeatherType[] = ['sunny', 'rain', 'wind', 'fog', 'winter'];

function rollShopSlots(allGenerals: General[]): ShopSlot[] {
  // 直購只賣「尚未被任何勢力持有」的武將（同點將台）：敵將靠俘虜招降，不在店裡賣
  const pool = allGenerals.filter((g) => !g.isStarter && !g.owned);
  const picked: ShopSlot[] = [];
  const used = new Set<string>();
  while (picked.length < 4 && used.size < pool.length) {
    const g = pool[Math.floor(Math.random() * pool.length)];
    if (used.has(g.id)) continue;
    used.add(g.id);
    picked.push({ generalId: g.id, price: getShopPrice(g.priceTier), sold: false });
  }
  return picked;
}

function makeMilitiaGeneral(): General {
  return {
    id: `militia_${Math.random().toString(36).slice(2, 6)}`,
    name: '守城民兵隊',
    faction: 'qun',
    primaryStat: 'tong',
    level: 1,
    exp: 0,
    rank: 0,
    stats: { wu: 45, tong: 45, zhi: 35, zheng: 30, mei: 30 },
    stamina: 80,
    maxStamina: 100,
    restTurns: 0,
    loyalty: 80,
    equippedStratagems: [],
    equipment: {},
    owned: false,
    tasks: { siegesWon: 0, duelsWon: 0, stratagemsHit: 0, troopsKilled: 0, completedTasks: [] },
  };
}

export function App() {
  const [config, setConfig] = useState<RoomConfig | null>(null);
  const [nodes, setNodes] = useState<MapNode[]>([]);
  const [generals, setGenerals] = useState<General[]>([]);
  const [economies, setEconomies] = useState<Record<FactionId, FactionEconomy>>({} as Record<FactionId, FactionEconomy>);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'city' | 'generals' | 'recruit' | 'diplomacy' | 'round7'>('city');

  // Turn & Time
  const [turn, setTurn] = useState(1);
  const [weather, setWeather] = useState<WeatherType>('sunny');
  const [activeEvent, setActiveEvent] = useState<RandomEventState | null>(null);
  const [relations, setRelations] = useState<DiplomacyRelation[]>([]);
  const [logs, setLogs] = useState<string[]>([]);

  // Battle Royale real-time states
  const [nowMs, setNowMs] = useState(Date.now());
  const [matchStartMs, setMatchStartMs] = useState(Date.now());
  const [marches, setMarches] = useState<MarchOrder[]>([]);
  const [shopSlots, setShopSlots] = useState<ShopSlot[]>([]);
  const [shopRefreshSec, setShopRefreshSec] = useState(60);
  const [gachaPity, setGachaPity] = useState(0);
  const [capitalHoldSec, setCapitalHoldSec] = useState(0);
  const [incomingAlert, setIncomingAlert] = useState<IncomingAttackAlert | null>(null);
  const [chencangReady, setChencangReady] = useState(false); // 暗度陳倉已備：下次出兵無視關隘封鎖

  // Modals
  const [battle, setBattle] = useState<BattleState | null>(null);
  const [editingPresetNodeId, setEditingPresetNodeId] = useState<string | null>(null);
  const [winnerBanner, setWinnerBanner] = useState<string | null>(null);
  const [showQuestModal, setShowQuestModal] = useState<boolean>(false);
  // 第四輪新功能：教學／存檔／戰績視窗、音效開關、連線在線人數
  const [showTutorial, setShowTutorial] = useState<boolean>(false);
  // 第二十一輪第一場引導提示條：可關、關了記住
  const [showFirstGuide, setShowFirstGuide] = useState<boolean>(() => shouldShowFirstGuide());
  const [firstGuideStep, setFirstGuideStep] = useState(0);
  const [showHowTo, setShowHowTo] = useState<boolean>(false); // 第十輪怎麼玩
  const [storyChapterId, setStoryChapterId] = useState<string | null>(null); // 第十一輪劇情模式待選章節
  const mpSeqRef = useRef(0); // 第十一輪連線狀態同步 seq 去重
  const [attackSetup, setAttackSetup] = useState<{ originId: string; targetId: string } | null>(null); // 第十輪進攻選擇
  const [pendingQuick, setPendingQuick] = useState(false); // 第十六輪快速體驗待開打
  const [pendingQuickPlay, setPendingQuickPlay] = useState(false); // 第十八輪快速遊玩待開打
  const onlineSeqRef = useRef(1); // 第十八輪連線同步 seq
  const onlineNoticeRef = useRef('');
  const [mapFocus, setMapFocus] = useState<{ nodeId: string; nonce: number } | null>(null); // 第十六輪點武將捲地圖
  const launchAttackRef = useRef<((origin: MapNode, target: MapNode, assignments: AttackAssignment[], formation: FormationId, bypass: boolean) => void) | null>(null);
  const [saveLoadMode, setSaveLoadMode] = useState<'save' | 'load' | null>(null);
  const [saves, setSaves] = useState<SaveSlotInfo[]>([]);
  const [showStats, setShowStats] = useState<boolean>(false);
  const [showRound19, setShowRound19] = useState<boolean>(false); // 第十九輪中心
  const [borrowPath, setBorrowPath] = useState<{ faction: FactionId; untilTurn: number } | null>(null); // 第十九輪借道
  const [careerStats, setCareerStats] = useState<CareerStats>(() => loadStats());
  const [battleReports, setBattleReports] = useState<BattleReport[]>(() => listBattleReports());
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [onlinePlayers, setOnlinePlayers] = useState<string[]>([]);
  // 第七輪
  const [bgmOn, setBgmOn] = useState<boolean>(() => isBgmEnabled());
  const [bgmAudible, setBgmAudible] = useState<boolean>(false); // 第九輪：音樂是否真的在響
  const [replaySteps, setReplaySteps] = useState<ReplayStep[] | null>(null);
  const [duelStreak, setDuelStreak] = useState(0);
  const [encirclementWins, setEncirclementWins] = useState(0);
  const [surrenderCount, setSurrenderCount] = useState(0);
  const gameRecordedRef = useRef(false);
  useEffect(() => { applyUiSettings(loadUiSettings()); }, []); // 第十一輪字體/速度設定

  // March composer state
  // 第六輪：出征可以帶多位武將（最多 5 位），不再只能派一個領軍
  const [marchGenIds, setMarchGenIds] = useState<string[]>([]);
  const [marchUnitId, setMarchUnitId] = useState<string>('t1_militia');
  const [marchTroops, setMarchTroops] = useState<number>(20000);
  const [marchFormation, setMarchFormation] = useState<FormationId>('yulin');
  const [bypassPass, setBypassPass] = useState<boolean>(false);

  // Optional WebSocket connection
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  // 大亂鬥計時器秒數（放 ref 才不會被 effect 重建歸零）
  const brSecRef = useRef(0);
  // 大亂鬥計時器讀的最新狀態（interval 每秒跑，但 effect 不必每秒重建）
  const latestRef = useRef({
    nodes,
    generals,
    economies,
    config,
    activeEvent,
    relations,
    // 下方三項在元件內較晚宣告，這裡先放佔位值；render 內的 latestRef.current = {...} 會立即以最新狀態覆寫
    playerFaction: 'wei' as Exclude<FactionId, 'neutral'>,
    newbieProtRemainingSec: 0,
    triggerBattle: null as unknown as (
      targetNode: MapNode,
      atkFaction: FactionId,
      atkGenIds: string[],
      atkUnitId: string,
      atkTroops: number,
      atkFormation: FormationId,
      isAutoDef: boolean,
      isAutoAtk?: boolean,
      originNodeId?: string,
      encirclementSides?: number,
      supplyMoralePenalty?: number,
      attackerAssignments?: MarchAssignment[]
    ) => void,
    pushLog: (() => {}) as (msg: string) => void, // 佔位值，見上方註解
    shopRefreshSec,
    capitalHoldSec,
    incomingAlert,
    marches,
    battle: null as unknown as BattleState | null,
  });

  const wsIntentionalCloseRef = useRef(false);
  const wsReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsAttemptRef = useRef(0);
  const wsJoinRef = useRef<{ url: string; roomCode: string; faction: FactionId; maxPlayers: number } | null>(null);

  // 第四輪：多人真正同步——把自己的行軍／戰鬥結果廣播給同房間的人。
  // 只在連線已建立時送，沒連線就是本機單人，不影響遊戲。
  const broadcastWs = (payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // 送不出去就算了
    }
  };

  // 連線伺服器：斷線自動重連（2s、4s、8s、16s、32s，最多 5 次）；收到非字串訊息直接忽略
  const connectWs = (url: string, roomCode: string, faction: FactionId, maxPlayers: number) => {
    // 離線時多人連線需要網路：明確提示並改玩本機 AI，不卡死、不白屏、不無限重連
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setWsConnected(false);
      pushLog('【連線】目前沒有網路，多人連線需要網路；已改為本機 AI 對戰，單人功能照常。');
      return;
    }
    wsIntentionalCloseRef.current = false;
    wsJoinRef.current = { url, roomCode, faction, maxPlayers };
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      setWsConnected(false);
      return;
    }
    ws.onopen = () => {
      wsAttemptRef.current = 0;
      setWsConnected(true);
      // 開房人數上限真的送給伺服器（伺服器端負責驗證與回傳 room_full）
      ws.send(JSON.stringify({ type: 'join', roomCode, faction, maxPlayers }));
      // 第四輪：加入後打招呼，伺服器會回在線名單（presence）
      ws.send(JSON.stringify({ type: 'presence', roomCode, faction }));
    };
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === 'room_full') {
          // 房間已滿：不斷線重連，直接回大廳、不進房
          pushLog('【連線】房間已滿，無法加入此房間。');
          alert('房間已滿，無法加入此房間，請換一個房間代碼再試。');
          disconnectWs();
          setConfig(null);
          return;
        }
        if ((data.type === 'chat' || data.type === 'system') && typeof data.message === 'string') {
          pushLog(`[連線] ${data.message}`);
          return;
        }
        // 第四輪：真正同步——別人的行軍、戰鬥結果、在線名單會寫進遊戲，
        // 不再像以前只印聊天訊息就丟掉。
        if (data.type === 'presence' && Array.isArray(data.players)) {
          setOnlinePlayers(data.players as string[]);
          return;
        }
        if (data.type === 'march' && typeof data.toNodeId === 'string' && typeof data.fromNodeId === 'string') {
          const target = latestRef.current.nodes.find((n) => n.id === data.toNodeId);
          if (target) {
            pushLog(
              `【連線】${FACTION_META[(data.owner as FactionId) || 'neutral']?.name ?? '友軍'}軍開赴 ${target.name}（${formatTroopsWithUnit(data.troops || 0)}）！`
            );
          }
          // 大亂鬥：把別人的行軍真的加進本地行軍表，抵達時會照常開戰／增援，
          // 而不是只看一條 log；已有的同一筆行軍不重複加。
          if (
            latestRef.current.config?.mode === 'battle_royale' &&
            typeof data.id === 'string' &&
            !latestRef.current.marches.some((m) => m.id === data.id)
          ) {
            setMarches((prev) => [
              ...prev,
              {
                id: data.id,
                fromNodeId: data.fromNodeId,
                toNodeId: data.toNodeId,
                owner: (data.owner as FactionId) || 'neutral',
                generalIds: Array.isArray(data.generalIds) ? data.generalIds : [],
                unitId: typeof data.unitId === 'string' ? data.unitId : 't1_militia',
                troops: typeof data.troops === 'number' ? data.troops : 10000,
                formation: (data.formation as FormationId) || 'yulin',
                startTimeMs: typeof data.startTimeMs === 'number' ? data.startTimeMs : Date.now(),
                arriveTimeMs: typeof data.arriveTimeMs === 'number' ? data.arriveTimeMs : Date.now() + 20000,
              },
            ]);
          }
          return;
        }
        if ((data.type === 'state_sync' || data.type === 'state_snapshot') && data.state && typeof data.state === 'object') {
          const seq = typeof data.seq === 'number' ? data.seq : 0;
          if (seq > 0 && !shouldApplySeq(mpSeqRef.current, seq)) return;
          if (seq > 0) mpSeqRef.current = seq;
          const s = data.state as { nodes?: MapNode[]; generals?: General[]; economies?: Record<FactionId, FactionEconomy>; turn?: number };
          if (Array.isArray(s.nodes)) setNodes(s.nodes);
          if (Array.isArray(s.generals)) setGenerals(s.generals);
          if (s.economies) setEconomies(s.economies);
          if (typeof s.turn === 'number') setTurn(s.turn);
          pushLog('【連線】已同步同房間玩家的戰局狀態。');
          return;
        }
        if (data.type === 'action' && data.action && typeof data.action === 'object') {
          pushLog(`【連線】同房間玩家行動：${String((data.action as { actionType?: string }).actionType ?? '行動')}`);
          return;
        }
        if (data.type === 'battle_result' && typeof data.targetNodeId === 'string') {
          const target = latestRef.current.nodes.find((n) => n.id === data.targetNodeId);
          pushLog(
            `【連線】${target?.name ?? '某城'} 戰鬥結束：${
              data.winner === 'attacker' ? '攻方獲勝' : data.winner === 'defender' ? '守方獲勝' : '平手'
            }（攻損 ${data.attackerLosses ?? 0}／守損 ${data.defenderLosses ?? 0}）。`
          );
          return;
        }
      } catch {
        // ignore
      }
    };
    ws.onerror = () => {
      setWsConnected(false);
    };
    ws.onclose = () => {
      setWsConnected(false);
      if (wsIntentionalCloseRef.current) return;
      const join = wsJoinRef.current;
      if (!join) return;
      if (wsAttemptRef.current >= 5) {
        pushLog('【連線】伺服器斷線，已停止重連，請檢查連線伺服器。');
        return;
      }
      const delay = 2000 * Math.pow(2, wsAttemptRef.current);
      wsAttemptRef.current += 1;
      pushLog(`【連線】已斷線，${delay / 1000} 秒後嘗試重新連線（第 ${wsAttemptRef.current} 次）…`);
      wsReconnectTimerRef.current = setTimeout(() => connectWs(join.url, join.roomCode, join.faction, join.maxPlayers), delay);
    };
    wsRef.current = ws;
  };

  const disconnectWs = () => {
    wsIntentionalCloseRef.current = true;
    if (wsReconnectTimerRef.current) {
      clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    wsRef.current?.close();
    wsRef.current = null;
    setWsConnected(false);
  };

  const pushLog = (msg: string) => {
    setLogs((prev) => [`[${new Date().toLocaleTimeString('zh-TW', { hour12: false })}] ${msg}`, ...prev].slice(0, 80));
  };

  const handleStartGame = (cfg: RoomConfig) => {
    const initNodes = createMapNodes(cfg.mapPreset, cfg.mode === 'battle_royale', cfg.playerFaction);
    const initGens = createInitialGenerals(
      cfg.playerFaction,
      Boolean(cfg.fairLevel10),
      cfg.selectedGeneralIds || []
    );
    // 大亂鬥：FACTION_META 有幾個勢力就開幾個經濟體（含南蠻）；快速遊戲維持魏蜀吳群
    const factions: FactionId[] =
      cfg.mode === 'battle_royale'
        ? (Object.keys(FACTION_META) as FactionId[]).filter((f) => f !== 'neutral')
        : ['wei', 'shu', 'wu', 'qun'];

    const initEcon = {} as Record<FactionId, FactionEconomy>;
    for (const f of factions) {
      initEcon[f] = {
        faction: f,
        name: FACTION_META[f].name,
        isPlayer: f === cfg.playerFaction,
        gold: cfg.mode === 'battle_royale' ? 1200 : 1000,
        food: 1200,
        troopPool: {
          t1_militia: 40000,
          t1_light_cav: 15000,
          t1_short_bow: 15000,
          t2_heavy_spear: 10000,
        },
        actionPoints: 3,
        maxActionPoints: 3,
        kills: 0,
        score: 0,
        eliminated: false,
        inventoryEquipment: [],
        reputation: 70,
        tp: 100, techLevels: {}, items: { ...STARTING_ITEMS }, // 第十四輪 TP/科技＋第十六輪道具配給
      };
      // 第七輪難度：AI 開局兵池按難度縮放
      if (f !== cfg.playerFaction) {
        const mult = difficultyParams(cfg.difficulty).aiTroopMult;
        for (const k of Object.keys(initEcon[f].troopPool)) {
          initEcon[f].troopPool[k] = Math.round(initEcon[f].troopPool[k] * mult);
        }
      }
    }

    // Assign player's starter city default defense preset（複製一份再改，不直接改 createMapNodes 回傳的物件）
    const starterGens = initGens.filter((g) => g.owned && g.faction === cfg.playerFaction);
    const playerCity = initNodes.find((n) => n.owner === cfg.playerFaction);
    const startNodes =
      playerCity && starterGens.length > 0
        ? initNodes.map((n) =>
            n.id === playerCity.id
              ? {
                  ...n,
                  defensePreset: {
                    ...n.defensePreset,
                    generalIds: starterGens.slice(0, 2).map((g) => g.id),
                  },
                }
              : n
          )
        : initNodes;

    // 第七輪：歷史戰役／自創地圖／自創武將套用到開局
    let finalNodes = startNodes;
    let finalGens: General[] = initGens.map((g) => ({
      ...g,
      cityId: g.faction === cfg.playerFaction ? playerCity?.id || null : (startNodes.find((n) => n.owner === g.faction)?.id || null),
      transfer: null,
    }));
    let finalEcon = initEcon;
    let scenarioObjective = '';
    let scenarioTargetCityIds: string[] | undefined;
    if (cfg.scenarioId) {
      const applied = applyScenario(finalNodes, finalGens, finalEcon, cfg.scenarioId, cfg.playerFaction);
      finalNodes = applied.nodes;
      finalGens = applied.generals;
      finalEcon = applied.economies as typeof initEcon;
      scenarioObjective = applied.objective;
      scenarioTargetCityIds = applied.targetCityIds;
    }
    if (cfg.useCustomMap) {
      const cm = loadCustomMap();
      if (cm) finalNodes = applyCustomMap(finalNodes, cm);
    }
    if (cfg.useCustomGeneral) {
      const cg = loadCustomGeneral();
      if (cg) {
        const gen = customGeneralToGeneral(cg);
        gen.faction = cfg.playerFaction;
        gen.cityId = finalNodes.find((n) => n.owner === cfg.playerFaction)?.id || null;
        finalGens = [...finalGens.filter((g) => g.id !== gen.id), gen];
      }
    }
    // 第十六輪我軍等級選擇（敵軍不變）
    const leveled = applyArmyLevelMode(finalGens, cfg.playerFaction, cfg.armyLevelMode);
    finalGens = leveled.generals;
    // 第十九輪養成：技能樹＋養成等級加成開局帶進戰場（只加我方武將）
    {
      const profile19 = loadProfile();
      finalGens = finalGens.map((g) => {
        if (g.faction !== cfg.playerFaction) return g;
        const b = skillBonuses(profile19.growth[g.id]);
        if (!b.wu && !b.tong && !b.zhi && !b.move && !b.stamina) return g;
        return {
          ...g,
          stats: { ...g.stats, wu: g.stats.wu + b.wu, tong: g.stats.tong + b.tong, zhi: g.stats.zhi + b.zhi },
          maxStamina: g.maxStamina + b.stamina,
          stamina: g.stamina + b.stamina,
          growthMoveBonus: b.move,
        };
      });
    }
    // 開局兵力保證（Alan 2026-12-15）：我方至少一座城守軍超過五萬（補到 9 萬，
    // 補的兵同兵種進總兵池）。劇本／自創地圖套用完才做，快速／戰役／劇情／大亂鬥都成立。
    const starting = ensurePlayerStartingGarrison(finalNodes, finalEcon, cfg.playerFaction);
    finalNodes = starting.nodes;
    finalEcon = starting.economies as typeof initEcon;
    if (starting.cityId) {
      // 第十三輪：非劇本開局我方武將全駐主城（守軍 9 萬那座）。
      // 舊版駐在地圖順序第一座我方城（蜀漢是漢中 2.3 萬），主城成都
      // 9 萬卻沒大將、旁邊又全是友城，進攻派不出五萬人。
      // 劇本開局保留劇本的武將駐地設計，只補沒落點的武將。
      finalGens = finalGens.map((g) =>
        g.owned && g.faction === cfg.playerFaction && (!cfg.scenarioId || cfg.quickExperience || !g.cityId) // 快速體驗全駐主城才能一鍵派兵
          ? { ...g, cityId: starting.cityId }
          : g,
      );
    }
    const finalPlayerCity =
      finalNodes.find((n) => n.id === starting.cityId) ||
      finalNodes.find((n) => n.owner === cfg.playerFaction) ||
      playerCity;
    // 第八輪：防禦預案按實際駐守重建（劇本移將後預案不再指向別城的武將）
    if (finalPlayerCity) {
      const stationedIds = finalGens
        .filter((g) => g.owned && g.faction === cfg.playerFaction && g.cityId === finalPlayerCity.id)
        .slice(0, 2)
        .map((g) => g.id);
      finalNodes = finalNodes.map((n) =>
        n.id === finalPlayerCity.id
          ? { ...n, defensePreset: { ...n.defensePreset, generalIds: stationedIds } }
          : n
      );
    }
    setConfig({ ...cfg, scenarioObjective: scenarioObjective || cfg.scenarioObjective, scenarioTargetCityIds });
    setNodes(finalNodes);
    setGenerals(finalGens);
    setEconomies(finalEcon);
    setSelectedNodeId(finalPlayerCity?.id || initNodes[0].id);
    setMarchGenIds(finalGens.filter((g) => g.owned && g.faction === cfg.playerFaction && g.cityId === finalPlayerCity?.id).slice(0, 1).map((g) => g.id));
    setTurn(1);
    setWeather('sunny');
    setActiveEvent(null);
    setRelations([]);
    setMarches([]);
    setShopSlots(rollShopSlots(initGens));
    setShopRefreshSec(60);
    setGachaPity(0);
    setCapitalHoldSec(0);
    setMatchStartMs(Date.now());
    setNowMs(Date.now());
    setBattle(null);
    setPendingQuick(Boolean(cfg.quickExperience));
    setPendingQuickPlay(Boolean(cfg.quickPlay));
    onlineSeqRef.current = 1;
    setWinnerBanner(null);
    setLogs([
      `開局成功！房間代碼：${cfg.roomCode}｜模式：${
        cfg.mode === 'battle_royale' ? '大亂鬥（即時無等待）' : '快速遊戲（回合制）'
      }｜勢力：${FACTION_META[cfg.playerFaction].name}｜AI難度：${cfg.difficulty === 'easy' ? '簡單' : cfg.difficulty === 'hard' ? '困難' : '普通'}${scenarioObjective ? `｜劇本目標：${scenarioObjective}` : ''}`,
      ...(starting.cityName
        ? [`我方主城${starting.cityName}守軍 ${formatTroopsWithUnit(starting.garrisonTotal)}（開局至少一城超過五萬）。`]
        : []),
      ...(leveled.targetLevel
        ? [`【我軍等級】${cfg.armyLevelMode === 'level99' ? '全軍 99 級' : '追上最高'}：我軍全員 Lv.${leveled.targetLevel}，敵軍不變。`]
        : []),
      ...(cfg.quickExperience ? ['【名戰役跳關】直接進攻戰役目標城，不用先經營大地圖。'] : []),
      ...(cfg.quickPlay ? [`【快速對戰】${cfg.quickPlay.teamSize}對${cfg.quickPlay.teamSize} ${cfg.quickPlay.opponent === 'online' ? `連線房間 ${cfg.quickPlay.roomCode ?? ''}` : '打 AI'}，直接進戰場。`] : []),
    ]);

    if (cfg.storyMode) {
      const chapter = STORY_CHAPTERS.find((c) => c.scenarioId === cfg.scenarioId) ?? STORY_CHAPTERS[0];
      setStoryChapterId(chapter.id);
    } else setStoryChapterId(null);
    brSecRef.current = 0;
    gameRecordedRef.current = false;
    disconnectWs();
    if (cfg.wsUrl) {
      connectWs(cfg.wsUrl, cfg.roomCode, cfg.playerFaction, cfg.maxPlayers);
    }
  };

  // 第四輪：存檔／讀檔
  const doSave = (slotId: string) => {
    if (!config) return;
    const ok = saveGame(
      slotId,
      buildSaveData({
        config,
        nodes,
        generals,
        economies,
        turn,
        weather,
        marches,
        shopSlots,
        gachaPity,
        logs,
        relations,
        battle,
        selectedNodeId, // 第十七輪：記存檔當下選中城，讀檔還原不跑掉
      })
    );
    pushLog(ok ? `【存檔】已存到 ${slotId === 'autosave' ? '自動存檔' : slotId}。` : '【存檔】存檔失敗（瀏覽器儲存空間不足？）。');
    playSound(ok ? 'coin' : 'error');
    setSaves(listSaves());
  };

  const doLoadSave = (slotId: string) => {
    const data = loadSave(slotId);
    if (!data) {
      pushLog('【讀檔】這個存檔是空的或已損壞。');
      return;
    }
    disconnectWs();
    setConfig(data.config);
    setNodes(data.nodes);
    setGenerals(data.generals);
    setEconomies(data.economies);
    // 第十七輪修復：選中城還原存檔當下那座（舊存檔沒記就保留讀檔前選中城，
    // 再不行才退回我方第一座城）；舊版一律選地圖順序第一座我方城，
    // 即時讀檔後選中城從成都跑到漢中。
    const restoredSelectedId =
      (data.selectedNodeId && data.nodes.some((n) => n.id === data.selectedNodeId) ? data.selectedNodeId : null) ||
      (selectedNodeId && data.nodes.some((n) => n.id === selectedNodeId) ? selectedNodeId : null) ||
      data.nodes.find((n) => n.owner === data.config.playerFaction)?.id ||
      data.nodes[0]?.id ||
      null;
    setSelectedNodeId(restoredSelectedId);
    setMarchGenIds([data.generals.find((g) => g.owned && g.faction === data.config.playerFaction)?.id || ''].filter(Boolean));
    setTurn(data.turn);
    setWeather(data.weather);
    setActiveEvent(null);
    setRelations(data.relations || []);
    setMarches(data.marches || []);
    setShopSlots(data.shopSlots || []);
    setShopRefreshSec(60);
    setGachaPity(data.gachaPity || 0);
    setCapitalHoldSec(0);
    // 大亂鬥讀檔後計時重算：免戰保護從讀檔當下重新起算 180 秒，避免讀到一半的保護期直接結束
    setMatchStartMs(Date.now());
    setNowMs(Date.now());
    setBattle(data.battle ?? null); // 第十六輪即時存檔：讀回戰場
    setWinnerBanner(null);
    setLogs(data.logs || [`讀檔成功！繼續第 ${data.turn} 回合。`]);
    brSecRef.current = 0;
    gameRecordedRef.current = false;
    setSaveLoadMode(null);
    // 第十七輪：讀檔日誌明寫還原了什麼——選中城與政令點都是存檔當下的值，
    // 不是讀檔後亂跳（政令點若存檔當下已花掉，讀回就是花掉後的數字）。
    const restoredCityName = data.nodes.find((n) => n.id === restoredSelectedId)?.name;
    const restoredEcon = data.economies[data.config.playerFaction];
    pushLog(`【讀檔】已讀取 ${slotId === 'autosave' ? '自動存檔' : slotId}，繼續第 ${data.turn} 回合${data.battle ? '，戰場恢復到存檔當下' : ''}${restoredCityName ? `，大地圖選中${restoredCityName}` : ''}${restoredEcon ? `，政令點 ${restoredEcon.actionPoints}/${restoredEcon.maxActionPoints}（存檔當下值）` : ''}。`);
    playSound('coin');
    if (data.config.wsUrl) {
      connectWs(data.config.wsUrl, data.config.roomCode, data.config.playerFaction, data.config.maxPlayers);
    }
  };

  const openSaveLoad = (mode: 'save' | 'load') => {
    setSaves(listSaves());
    setSaveLoadMode(mode);
  };

  useEffect(() => {
    return () => {
      disconnectWs();
    };
  }, []);

  // 回到大廳就斷開連線
  useEffect(() => {
    if (!config) disconnectWs();
  }, [config]);

  const playerFaction = config?.playerFaction || 'shu';
  const playerEcon = economies[playerFaction];

  // 第四輪：對局結算記一筆生涯戰績（只記一次），勝／敗播音效
  useEffect(() => {
    if (!winnerBanner || !config || gameRecordedRef.current) return;
    gameRecordedRef.current = true;
    const won = winnerBanner.startsWith('勝利') || winnerBanner.startsWith('大獲全勝');
    const sieges = generals
      .filter((g) => g.faction === playerFaction)
      .reduce((s, g) => s + g.tasks.siegesWon, 0);
    const duels = generals
      .filter((g) => g.faction === playerFaction)
      .reduce((s, g) => s + g.tasks.duelsWon, 0);
    setCareerStats(
      recordGameResult({
        won,
        kills: playerEcon?.kills ?? 0,
        siegesWon: sieges,
        duelsWon: duels,
        score: playerEcon?.score ?? playerEcon?.kills ?? 0,
      })
    );
    const generalScore = (playerEcon?.score ?? 0) + (playerEcon?.kills ?? 0) + nodes.filter((n) => n.owner === playerFaction).length * 1000;
    const generalCities = nodes.filter((n) => n.owner === playerFaction).length;
    addLocalScore({ name: FACTION_META[playerFaction].name, faction: playerFaction, score: generalScore, cities: generalCities, turns: turn, date: new Date().toISOString(), mode: 'general' });
    void submitCloudScore({ name: FACTION_META[playerFaction].name, faction: playerFaction, score: generalScore, cities: generalCities, turns: turn, mode: 'general' })
      .then((res) => pushLog(`【全玩家排行榜】${res.reason}`));
    void cfAddRecord({ name: FACTION_META[playerFaction].name, mode: 'general', result: won ? 'win' : 'lose', score: Math.min(generalScore, 100000), turns: turn, detail: `${FACTION_META[playerFaction].name} ${generalCities}城` });
    playSound(won ? 'victory' : 'defeat');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winnerBanner]);

  // 第十一輪真人連線：回合變化時廣播完整狀態快照給同房間玩家（沒連線時 broadcastWs 自動略過）
  useEffect(() => {
    if (!config || turn <= 1) return;
    broadcastWs({ type: 'state_sync', state: { nodes, generals, economies, turn } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);

  // 第四輪：快速遊戲每回合結束自動存檔（大亂鬥行軍多、狀態變化快，不自動存，只手動存）
  useEffect(() => {
    if (!config || config.mode !== 'quick' || turn <= 1 || winnerBanner) return;
    saveGame(
      'autosave',
      buildSaveData({
        config,
        nodes,
        generals,
        economies,
        turn,
        weather,
        marches,
        shopSlots,
        gachaPity,
        logs,
        relations,
        battle,
      })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);

  const ownedPlayerGenerals = useMemo(() => {
    if (!config) return [];
    // 敵方武將的 owned 是「被 AI 持有」，不是玩家的；兩種模式都要按勢力過濾
    return generals.filter((g) => g.owned && !g.capturedBy && g.faction === playerFaction);
  }, [config, generals, playerFaction]);

  const prisoners = useMemo(
    () => generals.filter((g) => g.capturedBy === playerFaction),
    [generals, playerFaction]
  );

  // 第七輪成就：必須在下方 `if (!config) return <Lobby/>` 提前 return 之前宣告。
  // 原本 useEffect 寫在提前 return 之後的 handlers 區，大廳渲染時 hooks 較少、
  // 開局進遊戲時多一個 useEffect，React 判定 hooks 順序改變（error #310）
  // 整棵樹卸載＝白屏，快速與大亂鬥都進不去。所有 hooks 都要無條件執行。
  const reputation = playerEcon?.reputation ?? 70;
  const [savedAchievements] = useState(() => loadAchievements());
  // 第九輪：成就跨局累計——本局進度與已存進度取最大值，新開一局不再歸零
  const achievements = mergeAchievementProgress(evaluateAchievements({
    generalsOwned: ownedPlayerGenerals.length,
    citiesOwned: nodes.filter((n) => n.owner === playerFaction).length,
    totalCities: nodes.filter((n) => n.type === 'city').length,
    duelsWon: ownedPlayerGenerals.reduce((a, g) => a + (g.tasks?.duelsWon ?? 0), 0),
    duelStreak,
    siegesWon: ownedPlayerGenerals.reduce((a, g) => a + (g.tasks?.siegesWon ?? 0), 0),
    kills: playerEcon?.kills ?? 0,
    encirclementWins,
    surrenders: surrenderCount,
  }), savedAchievements);
  const achievementsKey = achievements.map((a) => a.progress).join(',');
  // 第九輪音樂：開關記住開啟時，第一次點擊／按鍵就啟動音樂（瀏覽器擋自動播放），
  // 不再顯示開啟卻無聲、要關再開才有聲。hooks 必須在提前 return 之前。
  useEffect(() => {
    const unlock = () => {
      void unlockAudioAndBgm().then((playing) => setBgmAudible(playing || isBgmPlaying()));
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
  useEffect(() => {
    // 大廳還沒開局時進度是 0，不要把已存的成就進度洗掉
    if (!config) return;
    saveAchievements(achievements);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, achievementsKey]);

  // 第十六輪快速體驗：開局狀態就緒後一鍵派兵（留守3萬）直接進攻戰役目標城。
  // 第十七輪修復：規劃走 planQuickExperience——優先戰役目標城，目標不可達
  // 改打別城時日誌明寫改打哪城與原因，不再默默換城（官渡打成長安）。
  useEffect(() => {
    if (!pendingQuick || !config || battle || nodes.length === 0) return;
    const plan = planQuickExperience(nodes, config.scenarioTargetCityIds || [], playerFaction);
    const candidates = plan
      ? [plan, ...reachableAttackOrigins(nodes, plan.target.id, playerFaction)
          .filter((r) => r.origin.id !== plan.origin.id)
          .map((r) => ({ ...plan, origin: r.origin }))]
      : [];
    for (const { origin, target, notice } of candidates) {
      const originTotal = Object.values(origin.garrisonTroops).reduce((a, b) => a + b, 0);
      const assignments = buildDispatchWithReserveAssignments({ origin, generals: ownedPlayerGenerals, nodes, troopPool: playerEcon?.troopPool || {}, reserveTroops: Math.min(30000, Math.floor(originTotal / 3)) });
      if (assignments.length > 0 && launchAttackRef.current) {
        setPendingQuick(false);
        pushLog(`【名戰役跳關】${notice}`);
        launchAttackRef.current(origin, target, assignments, 'yulin', false);
        return;
      }
    }
    setPendingQuick(false);
    pushLog('【名戰役跳關】找不到可直接進攻的目標城，先在大地圖經營再出兵。');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuick, config, nodes, battle]);

  // 第十八輪快速遊玩：開局直接進短版戰場，不經營大地圖。
  useEffect(() => {
    if (!pendingQuickPlay || !config?.quickPlay || battle || generals.length === 0) return;
    setPendingQuickPlay(false);
    const cfg = config.quickPlay;
    const initial = cfg.initialBattle
      ? { ...cfg.initialBattle, quickPlay: cfg.initialBattle.quickPlay ? { ...cfg.initialBattle.quickPlay, playerSide: cfg.onlineSide ?? cfg.initialBattle.quickPlay.playerSide, onlineRoomCode: cfg.roomCode, onlineUid: cfg.onlineUid } : cfg.initialBattle.quickPlay }
      : createQuickPlayBattle(cfg, generals);
    onlineSeqRef.current = Math.max(1, onlineSeqRef.current);
    // 第十九輪隨機／編輯地圖：套用地形、天氣、夜戰
    if (config.customBattleMap && !cfg.initialBattle) {
      const cm = config.customBattleMap;
      initial.terrain = cm.terrain.map((row) => [...row]);
      initial.gridSize = cm.size;
      initial.weather = cm.weather;
      initial.night = cm.night;
      initial.targetNodeName = cm.name;
      initial.logs.push(`【自訂地圖】${cm.name}（${cm.size}×${cm.size}${cm.night ? '・夜戰' : ''}）開打！`);
    }
    setBattle(initial);
    pushLog(`【快速對戰】${cfg.teamSize}對${cfg.teamSize} ${cfg.battleKind === 'siege' ? '攻城戰' : cfg.battleKind === 'naval' ? '水戰' : '野戰'}開打，${cfg.maxTurns} 回合上限${cfg.opponent === 'online' ? `，連線房間 ${cfg.roomCode ?? ''}，你是${(cfg.onlineSide ?? 'attacker') === 'attacker' ? '攻方' : '守方'}` : '，打 AI'}。`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuickPlay, config, generals, battle]);

  // 第十八輪連線同步：訂閱房間，對手回合快照套用到本機戰場；心跳與離開提示。
  useEffect(() => {
    const qp = config?.quickPlay;
    if (!qp || qp.opponent !== 'online' || !qp.roomCode || !qp.onlineUid) return;
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void subscribeOnlineRoom(qp.roomCode, (room) => {
      if (cancelled) return;
      const presence = opponentPresence(
        Object.values(room.players).map((pl) => ({ uid: pl.uid, name: pl.name, status: pl.status, lastSeenMs: pl.lastSeenMs })),
        qp.onlineUid!, Date.now(),
      );
      const notice = presence.leftNames.length > 0
        ? `【連線】${presence.leftNames.join('、')} 已離開房間。你可以繼續打完，或回大廳重開。`
        : presence.staleNames.length > 0
          ? `【連線】${presence.staleNames.join('、')} 超過 45 秒沒心跳，可能斷線；對方可用同帳戶房間碼重連。`
          : '';
      if (notice && notice !== onlineNoticeRef.current) {
        onlineNoticeRef.current = notice;
        pushLog(notice);
      }
      if (room.battle && room.seq > onlineSeqRef.current && room.lastActorUid !== qp.onlineUid) {
        onlineSeqRef.current = room.seq;
        const incoming = room.battle;
        setBattle({
          ...incoming,
          quickPlay: incoming.quickPlay
            ? { ...incoming.quickPlay, playerSide: qp.onlineSide ?? incoming.quickPlay.playerSide, onlineRoomCode: qp.roomCode, onlineUid: qp.onlineUid }
            : incoming.quickPlay,
        });
        pushLog('【連線】對手回合已同步，輪到你下令。');
      }
    }, (reason) => pushLog(`【連線】${reason}`)).then((sub) => {
      if (cancelled) sub.unsubscribe?.();
      else unsub = sub.unsubscribe;
    });
    void heartbeatRoom(qp.roomCode);
    const timer = window.setInterval(() => void heartbeatRoom(qp.roomCode!), 15000);
    return () => { cancelled = true; unsub?.(); window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.quickPlay?.roomCode, config?.quickPlay?.onlineUid]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );
  // 第十九輪借道勢力（未到期才算）
  const borrowFactions: FactionId[] = borrowPath && borrowPath.untilTurn >= turn ? [borrowPath.faction] : [];
  // 第十九輪音樂換曲：戰鬥快板／勝利凱旋／大地圖慢板
  useEffect(() => {
    setBgmScene(winnerBanner ? 'victory' : battle ? 'battle' : 'map');
  }, [battle, winnerBanner]);

  // Bounty target (faction with most territories in BR)
  const bountyFaction = useMemo<FactionId | null>(() => {
    if (!config || config.mode !== 'battle_royale' || !config.bountyEnabled) return null;
    const counts: Record<string, number> = {};
    for (const n of nodes) {
      if (n.owner !== 'neutral') counts[n.owner] = (counts[n.owner] || 0) + 1;
    }
    let best: FactionId | null = null;
    let bestCnt = 1;
    for (const [f, c] of Object.entries(counts)) {
      if (c > bestCnt) {
        bestCnt = c;
        best = f as FactionId;
      }
    }
    return best;
  }, [config, nodes]);

  const holdsEmperor = useMemo(
    () => nodes.some((n) => n.owner === playerFaction && n.hasEmperor),
    [nodes, playerFaction]
  );

  const newbieProtRemainingSec = useMemo(() => {
    if (!config || config.mode !== 'battle_royale' || !config.newbieProtection) return 0;
    return Math.max(0, 180 - Math.floor((nowMs - matchStartMs) / 1000));
  }, [config, nowMs, matchStartMs]);

  // Helper: Launch tactical battle
  // 第七輪完整回放：每一步操作都記一張當下快照（單位位置／兵力／士氣／城門城牆），
  // 不是戰後用最終狀態假裝每一步。自動戰鬥記開戰＋結束兩張。
  const replaySnapshot = (state: BattleState, index: number): ReplayStep => ({
    ...makeReplaySteps({ ...state, logs: [state.logs[state.logs.length - 1] || '戰鬥開始'] })[0],
    index,
  });
  const handleBattleUpdate = (next: BattleState) => {
    const prevSteps = (next.replaySteps as ReplayStep[] | undefined) || [];
    const steps = [...prevSteps, replaySnapshot(next, prevSteps.length)].slice(-300);
    const withSteps = { ...next, replaySteps: steps };
    setBattle(withSteps);
    // 第十八輪連線：本機行動同步到 Firestore 房間（seq 遞增，舊快照不蓋新回合）。
    const qp = config?.quickPlay;
    if (qp?.opponent === 'online' && qp.roomCode && next.quickPlay) {
      onlineSeqRef.current += 1;
      const seq = onlineSeqRef.current;
      void publishRoomBattle(qp.roomCode, withSteps, seq).then((res) => {
        if (!res.ok) pushLog(`【連線】${res.reason}`);
      });
    }
  };

  // 第十八輪快速遊玩結算：不動大地圖，算分上本機＋全玩家排行榜，回大廳。
  const finishQuickPlayBattle = (finalBattle: BattleState) => {
    const qp = config?.quickPlay;
    if (!qp) { applyBattleResult(finalBattle); return; }
    const playerSide = finalBattle.quickPlay?.playerSide ?? qp.onlineSide ?? 'attacker';
    const score = quickPlayScore(finalBattle, playerSide);
    const won = finalBattle.winner === playerSide;
    const mode = `quick${qp.teamSize}v${qp.teamSize}`;
    const recordTurns = Math.min(finalBattle.turn, qp.maxTurns);
    addLocalScore({
      name: qp.playerName || '玩家', faction: qp.playerFaction, score,
      cities: 0, turns: recordTurns, date: new Date().toISOString(), mode,
    });
    pushLog(`【快速對戰結算明細】${won ? '勝利' : finalBattle.winner === 'draw' ? '平手' : '敗北'}，得分 ${score} 分＝勝負分＋剩餘兵力分＋殲敵分－回合分（${qp.teamSize}對${qp.teamSize}，第 ${recordTurns} 回合）；金幣／糧食不因快速對戰改變，已記本機排行榜。`);
    void submitQuickPlayScore({
      name: qp.playerName || '玩家', faction: qp.playerFaction, score,
      cities: 0, turns: recordTurns, date: new Date().toISOString(), mode,
    }).then((res) => pushLog(`【全玩家排行榜】${res.reason}`));
    void cfAddRecord({ name: qp.playerName || '玩家', mode, result: finalBattle.winner === 'draw' ? 'draw' : won ? 'win' : 'lose', score, turns: recordTurns, detail: `${qp.teamSize}對${qp.teamSize}` });
    recordRound19Battle(finalBattle, finalBattle.winner === 'draw' ? null : won, score);
    if (qp.opponent === 'online' && qp.roomCode) void leaveOnlineRoom(qp.roomCode);
    setBattle(null);
    setConfig(null);
  };

  const triggerBattle = (
    targetNode: MapNode,
    atkFaction: FactionId,
    atkGenIds: string[],
    atkUnitId: string,
    atkTroops: number,
    atkFormation: FormationId,
    isAutoDef: boolean,
    isAutoAtk = false,
    originNodeId?: string,
    encirclementSides?: number, // 第六輪：圍攻面數（不傳 = 單面）
    supplyMoralePenalty = 0, // 第七輪糧道：糧不足／斷糧時攻方士氣懲罰（真扣士氣，不只寫 log）
    attackerAssignments?: MarchAssignment[] // 第十輪：逐將選的兵種兵力，有值就照此出兵不平分
  ) => {
    // 第八輪兵力精確分配：總量不膨脹（舊版每隊至少 2000／5000，5 將分 6000 會變 10000）
    const splitTroops = (total: number, count: number): number[] => {
      if (count <= 0) return [];
      const base = Math.floor(total / count);
      const rem = total - base * count;
      return Array.from({ length: count }, (_, i) => base + (i < rem ? 1 : 0));
    };
    const atkGens = atkGenIds
      .map((gid) => generals.find((g) => g.id === gid))
      .filter((g): g is General => Boolean(g));
    const atkSplit = splitTroops(Math.max(0, atkTroops), Math.max(1, atkGens.length));
    const attackers: BattleArmyMember[] =
      attackerAssignments && attackerAssignments.length > 0
        ? attackerAssignments
            .flatMap((a) => {
              const g = generals.find((x) => x.id === a.generalId);
              return g
                ? [{ general: g, unitId: a.unitId, troops: Math.max(1, a.troops), formation: a.formation || atkFormation, deputy: generals.find((x) => x.id === a.deputyGeneralId), altUnitId: a.altUnitId }]
                : [];
            })
        : atkGens.length > 0
          ? atkGens.map((g, idx) => ({
              general: g,
              unitId: atkUnitId,
              troops: Math.max(1, atkSplit[idx]),
              formation: atkFormation,
            }))
          : [{ general: makeMilitiaGeneral(), unitId: atkUnitId, troops: Math.max(1, atkTroops), formation: atkFormation }];

    // 第八輪守城一致性＋第十一輪共用組建：守軍照 buildCityDefenders 出戰，
    // 與進攻選擇視窗的防禦力預估同一份守將／兵種／兵力／陣型，數字對得起來。
    const defPreset = targetNode.defensePreset;
    const defenders: BattleArmyMember[] = buildCityDefenders(targetNode, generals);

    // #65：挾天子出征士氣 +5（EMPEROR_HOLDER_BONUS.moraleBonus）：開戰時持有天子的勢力全軍士氣 +5
    const emperorMorale = (f: FactionId) =>
      nodes.some((n) => n.hasEmperor && n.owner === f) ? EMPEROR_HOLDER_BONUS.moraleBonus : 0;
    const bState = createBattleState({
      mode: config!.mode,
      node: targetNode,
      attackerFaction: atkFaction,
      defenderFaction: targetNode.owner,
      attackers,
      defenders,
      weather,
      isAutoAttacker: config?.twoPlayerLocal ? false : isAutoAtk,
      isAutoDefender: config?.twoPlayerLocal ? false : isAutoDef,
      twoPlayerLocal: Boolean(config?.twoPlayerLocal),
      techLevels: { attacker: economies[atkFaction]?.techLevels || {}, defender: economies[targetNode.owner]?.techLevels || {} },
      hasPort: targetNode.type === 'ferry' || targetNode.battlefieldTheme === 'river' || targetNode.neighbors.some((id) => nodes.find((n) => n.id === id)?.type === 'ferry'),
      supplyCutSides: { attacker: supplyMoralePenalty > 0 },
      items: { attacker: { ...(economies[atkFaction]?.items || {}) }, defender: { ...(economies[targetNode.owner]?.items || {}) } },
      defensePreset: defPreset,
      originNodeId,
      encirclementSides,
      moraleBonus: {
        attacker: emperorMorale(atkFaction) - supplyMoralePenalty,
        // 第七輪建設：兵營／箭塔／城牆提升駐軍士氣
        defender: emperorMorale(targetNode.owner) + buildingEffects(targetNode.buildings).garrisonMorale,
      },
    });

    // 第七輪建設：箭塔開戰箭雨——先射攻方先鋒一輪（每級 800 傷）
    const arrowDmg = buildingEffects(targetNode.buildings).arrowDamage;
    if (arrowDmg > 0) {
      const vanguard = bState.units.find((u) => u.side === 'attacker' && u.troops > 0);
      if (vanguard) {
        const dealt = Math.min(arrowDmg, Math.max(0, vanguard.troops - 1));
        vanguard.troops -= dealt;
        bState.logs.push(`【箭塔】${targetNode.name} 箭塔萬箭齊發，${vanguard.generalName} 部隊損失 ${dealt} 兵！`);
      }
    }
    if (supplyMoralePenalty > 0) {
      bState.logs.push(`【糧道】攻方糧草不繼，全軍士氣 -${supplyMoralePenalty}！`);
    }

    bState.replaySteps = [replaySnapshot(bState, 0)];
    if (!config?.twoPlayerLocal && isAutoAtk && isAutoDef) {
      const resolved = resolveFullAutoBattle(bState);
      resolved.replaySteps = [replaySnapshot(bState, 0), replaySnapshot(resolved, 1)];
      applyBattleResult(resolved);
    } else if (!config?.twoPlayerLocal && isAutoAtk && !isAutoDef) {
      // 第八輪：玩家守城時，敵軍攻方第一回合由 AI 先打完再交給玩家，
      // 不再停在敵軍回合讓玩家操控敵將（實測可幫孫策變陣）。
      const afterAi = runAiBattleTurn(bState);
      afterAi.replaySteps = [replaySnapshot(bState, 0), replaySnapshot(afterAi, 1)];
      if (afterAi.finished) applyBattleResult(afterAi);
      else setBattle(afterAi);
    } else {
      setBattle(bState);
    }
  };

  // 雙軌升級・任務軌：GeneralTasks 計數達 UPGRADE_TASK_THRESHOLDS 即免費升 1 級（每項任務只領一次）
  const checkTaskMilestones = (g: General): { general: General; logs: string[] } => {
    let updated = g;
    const logs: string[] = [];
    const T = UPGRADE_TASK_THRESHOLDS;
    const grant = (taskId: string, label: string) => {
      if (updated.tasks.completedTasks.includes(taskId)) return;
      updated = applyLevelUp({
        ...updated,
        tasks: { ...updated.tasks, completedTasks: [...updated.tasks.completedTasks, taskId] },
      });
      logs.push(`【任務達成】${updated.name} ${label}，免費升 1 級！`);
    };
    if (updated.tasks.siegesWon >= T.siege) grant('siege', `累計攻城 ${T.siege} 次`);
    if (updated.tasks.duelsWon >= T.duelWin) grant('duel', `單挑勝 ${T.duelWin} 次`);
    if (updated.tasks.stratagemsHit >= T.stratagemHit) grant('stratagem', `計謀命中 ${T.stratagemHit} 次`);
    if (updated.tasks.troopsKilled >= T.kills) grant('kills', `累計殲敵 ${formatTroops(T.kills)}`);
    return { general: updated, logs };
  };

  const applyBattleResult = (finalBattle: BattleState) => {
    const atkWon = finalBattle.winner === 'attacker';
    const isDraw = finalBattle.winner === 'draw';
    const summary = finalBattle.summary || {
      attackerLosses: 0,
      defenderLosses: 0,
      capturedGeneralIds: [],
      goldLooted: 0,
    };

    // 寶箱判定用最新 nodes（render 閉包可能已舊）
    const tNode = latestRef.current.nodes.find((n) => n.id === finalBattle.targetNodeId);
    let treasureEqId: string | null = null;
    if (atkWon && tNode?.hasTreasureBox) {
      treasureEqId = EQUIPMENT_LIST[Math.floor(Math.random() * EQUIPMENT_LIST.length)].id;
    }

    // 戰後駐軍：攻下城的守軍＝攻方生還者（按兵種分組），不再固定 1000；
    // 守住城的守軍扣掉守方戰損（按兵種扣，預案防禦除外——預案部隊是從總池抽的，戰損已扣總池）；
    // 戰敗時攻方生還者回出發城守軍（出發城已失或非玩家出征時不回城，仍按舊規則回總池）
    const attackerSurvivors: Record<string, number> = {};
    for (const u of finalBattle.units) {
      if (u.side === 'attacker' && u.troops > 0) {
        attackerSurvivors[u.unitId] = (attackerSurvivors[u.unitId] || 0) + u.troops;
      }
    }
    const defenderLossesByUnit: Record<string, number> = {};
    for (const u of finalBattle.units) {
      if (u.side === 'defender') {
        const loss = Math.max(0, u.maxTroops - Math.max(0, u.troops));
        if (loss > 0) defenderLossesByUnit[u.unitId] = (defenderLossesByUnit[u.unitId] || 0) + loss;
      }
    }
    const usedPresetDefense =
      tNode?.owner === playerFaction && (tNode.defensePreset?.generalIds.length ?? 0) > 0;
    const originNode = finalBattle.originNodeId
      ? latestRef.current.nodes.find((n) => n.id === finalBattle.originNodeId)
      : undefined;
    const returnToOrigin =
      !atkWon &&
      !isDraw &&
      finalBattle.attackerFaction === playerFaction &&
      originNode !== undefined &&
      originNode.owner === playerFaction &&
      Object.keys(attackerSurvivors).length > 0;

    // 節點歸屬／城門城牆：先算出新陣列再寫入，latestRef 保持最新（同一 tick 兩場戰鬥也不互相覆蓋）
    const nextNodes = latestRef.current.nodes.map((n) => {
      if (n.id === finalBattle.targetNodeId) {
        if (atkWon) {
          return {
            ...n,
            owner: finalBattle.attackerFaction,
            gateHp: Math.max(5000, Math.round(n.maxGateHp * 0.5)),
            wallHp: Math.max(10000, Math.round(n.maxWallHp * 0.6)),
            garrisonTroops:
              Object.keys(attackerSurvivors).length > 0 ? attackerSurvivors : { t1_militia: 5000 },
            hasTreasureBox: false,
          };
        }
        const heldGarrison = { ...n.garrisonTroops };
        if (!usedPresetDefense) {
          for (const [uid, loss] of Object.entries(defenderLossesByUnit)) {
            heldGarrison[uid] = Math.max(0, (heldGarrison[uid] || 0) - loss);
          }
        }
        return {
          ...n,
          gateHp: Math.max(0, finalBattle.gateHp),
          wallHp: Math.max(0, finalBattle.wallHp),
          garrisonTroops: heldGarrison,
        };
      }
      if (returnToOrigin && n.id === finalBattle.originNodeId) {
        const garrison = { ...n.garrisonTroops };
        for (const [uid, cnt] of Object.entries(attackerSurvivors)) {
          garrison[uid] = (garrison[uid] || 0) + cnt;
        }
        return { ...n, garrisonTroops: garrison };
      }
      return n;
    });
    latestRef.current.nodes = nextNodes;
    setNodes(nextNodes);

    // 經濟：賞金／寶箱先算好，updater 內不再發 log
    const treasureEq = treasureEqId ? EQUIPMENT_LIST.find((e) => e.id === treasureEqId) : undefined;
    setEconomies((prev) => {
      const next = structuredClone(prev);
      const atkE = next[finalBattle.attackerFaction];
      const defE = next[finalBattle.defenderFaction];

      if (atkE) {
        atkE.kills += summary.defenderLosses;
        atkE.tp = (atkE.tp || 0) + (finalBattle.tpEarned?.attacker || 0) + (atkWon ? 150 : 0); // 第十四輪TP：傷害+攻城勝利
        if (atkE.faction === playerFaction) {
          // 玩家出兵時已從兵池扣除，生還者歸隊（只歸還實際存活的兵）
          for (const u of finalBattle.units) {
            if (u.side === 'attacker' && u.troops > 0) {
              atkE.troopPool[u.unitId] = (atkE.troopPool[u.unitId] || 0) + u.troops;
            }
          }
        } else {
          // AI 出兵不扣池，戰損照實扣
          let rem = summary.attackerLosses;
          for (const uid of Object.keys(atkE.troopPool)) {
            const take = Math.min(atkE.troopPool[uid], rem);
            atkE.troopPool[uid] -= take;
            rem -= take;
            if (rem <= 0) break;
          }
        }
        if (atkWon) {
          const bountyMult =
            bountyFaction && finalBattle.defenderFaction === bountyFaction ? 1.5 : 1.0;
          atkE.gold += Math.round(summary.goldLooted * bountyMult);
          if (treasureEqId) atkE.inventoryEquipment.push(treasureEqId);
          if (summary.lootEquipmentId) atkE.inventoryEquipment.push(summary.lootEquipmentId);
        }
        // 第十六輪道具背包戰後同步（用掉的真扣、剩的帶回）
        if (finalBattle.items?.attacker) atkE.items = { ...finalBattle.items.attacker };
      }
      if (defE && finalBattle.defenderFaction !== 'neutral') {
        if (!atkWon && !isDraw) {
          defE.gold += summary.goldLooted;
          if (summary.lootEquipmentId) defE.inventoryEquipment.push(summary.lootEquipmentId);
        }
        if (finalBattle.items?.defender) defE.items = { ...finalBattle.items.defender };
        defE.kills += summary.attackerLosses;
        defE.tp = (defE.tp || 0) + (finalBattle.tpEarned?.defender || 0) + (!atkWon && !isDraw ? 100 : 0);
        let rem = summary.defenderLosses;
        for (const uid of Object.keys(defE.troopPool)) {
          const take = Math.min(defE.troopPool[uid], rem);
          defE.troopPool[uid] -= take;
          rem -= take;
          if (rem <= 0) break;
        }
      }
      return next;
    });

    // 武將體力／經驗／任務／俘虜：先用最新 generals 純算，再一次寫入；log 在 updater 外面發
    const battleLogs: string[] = [];
    const generalUpdates = new Map<string, General>();
    for (const g of latestRef.current.generals) {
      const bu = finalBattle.units.find((u) => u.generalId === g.id);
      let updated = { ...g };
      let changed = false;
      if (bu) {
        updated.stamina = Math.max(0, bu.stamina);
        if (updated.stamina === 0) {
          updated.restTurns = 2;
          updated.restUntilMs = Date.now() + 60000;
        }
        // EXP gain
        const won = (bu.side === 'attacker' && atkWon) || (bu.side === 'defender' && !atkWon);
        const expGain = won ? 50 : 20;
        updated.exp += expGain;
        updated.tasks = {
          ...updated.tasks,
          siegesWon: updated.tasks.siegesWon + (atkWon && bu.side === 'attacker' ? 1 : 0),
          troopsKilled:
            updated.tasks.troopsKilled +
            (bu.side === 'attacker' ? summary.defenderLosses : summary.attackerLosses),
          stratagemsHit: updated.tasks.stratagemsHit + (finalBattle.stratagemHitsByGeneral[g.id] || 0),
          // 單挑勝由引擎在單挑結算時記（duelWinsByGeneral），戰後一次寫入任務：
          // 舊寫法只靠關閉單挑視窗回報，戰鬥因單挑傷害結束、玩家先點「確認戰果」時勝場就丟了
          duelsWon: updated.tasks.duelsWon + (finalBattle.duelWinsByGeneral[g.id] || 0),
        };
        // 第五輪：參戰武將的位置結算——打完仗人就在戰場城：攻下城的攻方武將駐守新城，
        // 戰敗的攻方回出發城，守方留在本城；行軍標記清除（人已經到了，不再是「在路上」）。
        // 第九輪戰敗撤回：守城敗（城被攻下）的倖存守將撤到最近己城，不再滯留敵城；
        // 攻方敗且出發城已失時同樣撤到最近己城；平手攻方回出發城／最近己城。
        updated.transfer = null;
        const retreatTo = () =>
          nearestOwnedCityId(nextNodes, finalBattle.targetNodeId, g.faction);
        if (summary.capturedGeneralIds.includes(g.id)) {
          updated.cityId = finalBattle.targetNodeId; // 被俘關押在戰場城，面板會明確顯示
        } else if (bu.side === 'attacker') {
          if (atkWon) updated.cityId = finalBattle.targetNodeId;
          else if (
            finalBattle.originNodeId &&
            nextNodes.find((n) => n.id === finalBattle.originNodeId)?.owner === g.faction
          ) {
            updated.cityId = finalBattle.originNodeId;
          } else {
            updated.cityId = retreatTo();
            if (updated.cityId && !isDraw) {
              battleLogs.push(
                `【撤退】${g.name} 戰敗撤回${nextNodes.find((n) => n.id === updated.cityId)?.name ?? '己城'}，可重新出征。`
              );
            }
          }
        } else if (atkWon) {
          updated.cityId = retreatTo();
          if (updated.cityId) {
            battleLogs.push(
              `【撤退】${g.name} 守城戰敗，撤回${nextNodes.find((n) => n.id === updated.cityId)?.name ?? '己城'}，可重新出征。`
            );
          } else {
            battleLogs.push(`【撤退】${g.name} 守城戰敗且無城可退，暫時待命。`);
          }
        } else {
          updated.cityId = finalBattle.targetNodeId;
        }
        if ((finalBattle.duelWinsByGeneral[g.id] || 0) > 0) {
          battleLogs.push(
            `【單挑】${g.name} 本戰單挑獲勝 ${finalBattle.duelWinsByGeneral[g.id]} 次！（累計 ${updated.tasks.duelsWon} 勝）`
          );
        }
        // Auto level-up on EXP or task milestone
        while (updated.level < 99 && updated.exp >= updated.level * 100) {
          updated = applyLevelUp(updated);
        }
        // 任務升級：四項計數達 UPGRADE_TASK_THRESHOLDS 即免費升 1 級
        const taskCheck = checkTaskMilestones(updated);
        updated = taskCheck.general;
        battleLogs.push(...taskCheck.logs);
        changed = true;
      }
      if (summary.capturedGeneralIds.includes(g.id)) {
        updated.capturedBy = atkWon ? finalBattle.attackerFaction : finalBattle.defenderFaction;
        updated.transfer = null;
        updated.cityId = finalBattle.targetNodeId;
        battleLogs.push(
          `【俘虜】${g.name} 戰敗被${FACTION_META[updated.capturedBy].name}俘虜，關押於${finalBattle.targetNodeName}（武將面板可查看；被俘期間不能出征）。`
        );
        changed = true;
      }
      if (changed) generalUpdates.set(g.id, updated);
    }
    if (generalUpdates.size > 0) {
      const nextGenerals = latestRef.current.generals.map((g) => generalUpdates.get(g.id) || g);
      latestRef.current.generals = nextGenerals;
      setGenerals(nextGenerals);
    }

    if (treasureEq) {
      pushLog(`【寶箱】攻下 ${tNode?.name} 獲得神兵／名馬：${treasureEq.name}！`);
    }
    if (summary.goldLooted > 0 && !isDraw) {
      pushLog(`【繳獲】${atkWon ? FACTION_META[finalBattle.attackerFaction].name : FACTION_META[finalBattle.defenderFaction].name} 繳獲 ${summary.goldLooted} 金${summary.lootEquipmentName ? `，並從${summary.lootFromGeneralName}身上繳獲【${summary.lootEquipmentName}】入裝備庫` : ''}，已入帳。`);
    }
    pushLog(`【結算明細】金幣：繳獲 ${summary.goldLooted} 金入勝方；糧食：本場戰鬥不另外增減（出征糧耗已在出兵時扣除）；TP：攻方戰鬥賺 ${finalBattle.tpEarned?.attacker || 0}${atkWon ? '＋勝利 150' : ''}、守方戰鬥賺 ${finalBattle.tpEarned?.defender || 0}${!atkWon && !isDraw ? '＋守勝 100' : ''}；生還兵力照兵種歸隊／駐城，戰損攻 ${formatTroops(summary.attackerLosses)}／守 ${formatTroops(summary.defenderLosses)}。`);
    for (const line of battleLogs) pushLog(line);
    pushLog(
      isDraw
        ? `【戰報】雙方同歸於盡，平手！${finalBattle.targetNodeName} 仍由 ${FACTION_META[finalBattle.defenderFaction].name} 守住。`
        : atkWon
        ? `【戰報】${FACTION_META[finalBattle.attackerFaction].name} 攻克 ${finalBattle.targetNodeName}！（攻損 ${formatTroops(summary.attackerLosses)}／守損 ${formatTroops(summary.defenderLosses)}）`
        : `【戰報】${FACTION_META[finalBattle.defenderFaction].name} 成功守住 ${finalBattle.targetNodeName}！`
    );

    // 第四輪：戰報存起來（戰績視窗可回看、可匯出 JSON），戰鬥結果廣播給同房玩家，
    // 玩家參戰的勝負播音效。
    setBattleReports(
      recordBattleReport({
        id: `report_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        at: Date.now(),
        mode: config?.mode ?? 'quick',
        nodeName: finalBattle.targetNodeName,
        attackerFaction: finalBattle.attackerFaction,
        defenderFaction: finalBattle.defenderFaction,
        winner: finalBattle.winner ?? 'draw',
        attackerLosses: summary.attackerLosses,
        defenderLosses: summary.defenderLosses,
        capturedGeneralIds: summary.capturedGeneralIds,
        goldLooted: summary.goldLooted,
        logLines: finalBattle.logs.slice(-20),
        replaySteps: finalBattle.replaySteps && finalBattle.replaySteps.length > 0 ? finalBattle.replaySteps : makeReplaySteps(finalBattle),
      })
    );
    broadcastWs({
      type: 'battle_result',
      targetNodeId: finalBattle.targetNodeId,
      targetNodeName: finalBattle.targetNodeName,
      attackerFaction: finalBattle.attackerFaction,
      defenderFaction: finalBattle.defenderFaction,
      winner: finalBattle.winner ?? 'draw',
      attackerLosses: summary.attackerLosses,
      defenderLosses: summary.defenderLosses,
    });
    if (finalBattle.attackerFaction === playerFaction || finalBattle.defenderFaction === playerFaction) {
      playSound(atkWon === (finalBattle.attackerFaction === playerFaction) && !isDraw ? 'victory' : isDraw ? 'click' : 'defeat');
      // 第七輪成就計數：圍攻勝、勸降、單挑連勝
      const playerWon = !isDraw && atkWon === (finalBattle.attackerFaction === playerFaction);
      if (playerWon && finalBattle.attackerFaction === playerFaction && (finalBattle.encirclementSides ?? 1) >= 2) setEncirclementWins((v) => v + 1);
      if (finalBattle.surrenderedGeneralIds?.length) setSurrenderCount((v) => v + finalBattle.surrenderedGeneralIds.length);
      const duelWins = Object.entries(finalBattle.duelWinsByGeneral || {}).filter(([gid]) => latestRef.current.generals.find((g) => g.id === gid)?.faction === playerFaction).reduce((a, [, v]) => a + v, 0);
      setDuelStreak((v) => (duelWins > 0 ? v + duelWins : 0));
      // 第八輪：戰績每場即時累計（舊版只在整局結束才記，打完攻城戰績全 0）
      recordRound19Battle(finalBattle, isDraw ? null : playerWon);
      setCareerStats(
        recordBattleResult({
          won: playerWon,
          draw: isDraw,
          kills: finalBattle.attackerFaction === playerFaction ? summary.defenderLosses : summary.attackerLosses,
          siegeWon: playerWon && finalBattle.attackerFaction === playerFaction && finalBattle.isSiege,
          duelsWon: duelWins,
        })
      );
    }

    // 戰後若玩家失去所有城池，立即判敗（不只在回合結束時檢查）
    if (!nextNodes.some((n) => n.owner === playerFaction)) {
      setWinnerBanner('敗北：我方已失去所有城池。');
    }
    // 第九輪：只關掉這一場戰鬥。大亂鬥背景 AI 戰鬥結算時若玩家戰鬥還開著，
    // 舊版無條件 setBattle(null) 會把玩家按了自動結算的戰鬥整場抹掉（無戰果無戰報）。
    setBattle((prev) => (prev && prev.id === finalBattle.id ? null : prev));
  };

  // ===== BATTLE ROYALE REAL-TIME LOOP =====
  // 計時器用 ref 累計秒數、透過 latestRef 讀最新狀態，effect 不再因 nodes/generals/保護秒數每秒重建
  // （舊寫法：secCounter 在 effect 內、effect 依賴 newbieProtRemainingSec，每秒重建 → 保護期內永遠結算不到；
  //  且 10 秒體力恢復改了 generals 又重建 → secCounter 到不了 22，AI 永遠不出兵）
  latestRef.current = {
    nodes,
    generals,
    economies,
    config,
    activeEvent,
    relations,
    playerFaction,
    newbieProtRemainingSec,
    triggerBattle,
    pushLog,
    shopRefreshSec,
    capitalHoldSec,
    incomingAlert,
    marches,
    battle, // 第六輪：大亂鬥行軍抵達時要看有沒有正在打的仗（援軍加入）
  };

  useEffect(() => {
    if (!config || config.mode !== 'battle_royale' || winnerBanner) return;

    const timer = setInterval(() => {
      const now = Date.now();
      const L = latestRef.current;
      const cfg = L.config;
      if (!cfg || cfg.mode !== 'battle_royale') return;
      setNowMs(now);
      brSecRef.current += 1;
      const secCounter = brSecRef.current;
      const protSec = cfg.newbieProtection
        ? Math.max(0, 180 - Math.floor((now - matchStartMs) / 1000))
        : 0;
      // 大亂鬥參戰勢力以 FACTION_META 為準（含南蠻），不用寫死四勢力
      const brFactions = (Object.keys(FACTION_META) as FactionId[]).filter((f) => f !== 'neutral');

      // 0. 第五輪：調度抵達（大亂鬥即時）——時間到了的武將進駐目的城
      // （放在體力恢復等功能更新之前，整包寫入才不會蓋掉它們）
      {
        const { generals: nextGens, arrived } = settleTransfers(L.generals, 0, now, 'battle_royale', L.nodes);
        if (arrived.length > 0) {
          setGenerals(nextGens);
          L.generals = nextGens;
          setNodes((prev) =>
            prev.map((n) => {
              const inc = arrived.filter((a) => a.destCityId === n.id && a.unitId && (a.troops ?? 0) > 0);
              if (inc.length === 0) return n;
              const garrison = { ...n.garrisonTroops };
              for (const a of inc) garrison[a.unitId!] = (garrison[a.unitId!] || 0) + (a.troops ?? 0);
              return { ...n, garrisonTroops: garrison };
            })
          );
          for (const a of arrived) {
            const destName = L.nodes.find((n) => n.id === a.destCityId)?.name ?? '';
            L.pushLog(`【調動抵達】${a.general.name} 已抵達${destName}。`);
          }
        }
      }

      // 1. Every 5s: Resource settlement for all factions + BR victory checks
      if (secCounter % 5 === 0) {
        const foodMult = L.activeEvent?.id === 'locust' ? 0.5 : 1.0;
        // 挾天子：玩家持有獻帝所在城時，回合收入乘 EMPEROR_HOLDER_BONUS.taxMult
        const emperorHeld = L.nodes.some((n) => n.hasEmperor && n.owner === L.playerFaction);
        setEconomies((prev) => {
          const next = structuredClone(prev);
          for (const n of L.nodes) {
            if (n.owner !== 'neutral' && next[n.owner]) {
              const emperorMult =
                n.owner === L.playerFaction && emperorHeld ? EMPEROR_HOLDER_BONUS.taxMult : 1;
              next[n.owner].gold += Math.round(n.taxGold * 0.025 * emperorMult); // 第八輪：大亂鬥產出 0.4→0.025（舊版保護期金糧 1000→8600、每分鐘 +2400；新版大城約 +13/5秒、+156/分鐘，保護期約 +468）
              next[n.owner].food += Math.round(n.taxFood * 0.025 * foodMult);
            }
          }
          return next;
        });

        // 同盟貿易：玩家有生效同盟時，每次結算 +tradeBonus 金
        const hasAlly = L.relations.some(
          (r) =>
            r.status === 'ally' &&
            (r.factionA === L.playerFaction || r.factionB === L.playerFaction) &&
            (r.untilMs === undefined || now < r.untilMs)
        );
        if (hasAlly) {
          setEconomies((prev) => ({
            ...prev,
            [L.playerFaction]: {
              ...prev[L.playerFaction],
              gold: prev[L.playerFaction].gold + Math.round(DIPLOMACY_EFFECTS.ally.tradeBonus / 10), // 第八輪同盟貿易每5秒 +10（舊版 +100/5秒同樣膨脹）
            },
          }));
        }

        // 勝利：30 分鐘積分結算（每城 1000 分＋殲敵數）
        if (cfg.brVictory === 'score_30m' && now - matchStartMs >= 30 * 60 * 1000) {
          const scores = brFactions.map((f) => {
            const cities = L.nodes.filter((n) => n.owner === f).length;
            const kills = L.economies[f]?.kills ?? 0;
            return { f, score: cities * 1000 + kills, cities, kills };
          });
          scores.sort((a, b) => b.score - a.score);
          const top = scores[0];
          const myRank = scores.findIndex((s) => s.f === L.playerFaction) + 1;
          setEconomies((prev) => {
            const next = structuredClone(prev);
            for (const sc of scores) {
              if (next[sc.f]) next[sc.f].score = sc.score;
            }
            return next;
          });
          if (top.f === L.playerFaction) {
            setWinnerBanner(`勝利！30 分鐘積分結算第一（${top.score} 分：${top.cities} 城＋殲敵 ${formatTroops(top.kills)}）！`);
          } else {
            setWinnerBanner(`對局結束：30 分鐘積分結算，${FACTION_META[top.f].name} 以 ${top.score} 分奪冠（我方第 ${myRank} 名）。`);
          }
        }

        // 勝利：最後存活者（每 5 秒檢查）
        if (cfg.brVictory === 'last_survivor') {
          const alive = brFactions.filter((f) =>
            L.nodes.some((n) => n.owner === f)
          );
          if (!alive.includes(L.playerFaction)) {
            setWinnerBanner('敗北：我方已被消滅。');
          } else if (alive.length === 1) {
            setWinnerBanner(`勝利！${FACTION_META[L.playerFaction].name} 是最後的存活者！`);
          }
          setEconomies((prev) => {
            const next = structuredClone(prev);
            for (const f of brFactions) {
              if (next[f]) next[f].eliminated = !alive.includes(f);
            }
            return next;
          });
        }
      }

      // 2. Every 10s: Garrisoned generals recover +5 stamina; BR rest turns tick down
      if (secCounter % 10 === 0) {
        setGenerals((prev) =>
          prev.map((g) => ({
            ...g,
            stamina: Math.min(g.maxStamina, g.stamina + 5),
            restTurns:
              g.restTurns > 0 && (!g.restUntilMs || now >= g.restUntilMs) ? g.restTurns - 1 : g.restTurns,
          }))
        );
      }

      // 2b. Every 30s: BR action points +1 (up to max)
      if (secCounter % 30 === 0) {
        setEconomies((prev) => ({
          ...prev,
          [L.playerFaction]: {
            ...prev[L.playerFaction],
            actionPoints: Math.min(
              prev[L.playerFaction].maxActionPoints,
              prev[L.playerFaction].actionPoints + 1
            ),
          },
        }));
      }

      // 3. Shop 60s countdown
      if (L.shopRefreshSec <= 1) {
        setShopSlots(rollShopSlots(L.generals));
        setShopRefreshSec(60);
      } else {
        setShopRefreshSec(L.shopRefreshSec - 1);
      }

      // 4. Capital hold 5m victory check
      const holdsCapital = L.nodes.some((n) => n.isCapitalTarget && n.owner === L.playerFaction);
      if (holdsCapital) {
        const holdSec = L.capitalHoldSec + 1;
        if (holdSec >= 300 && cfg.brVictory === 'hold_capital_5m') {
          setWinnerBanner(`勝利！${FACTION_META[L.playerFaction].name} 連續守住皇城滿 5 分鐘，稱霸天下！`);
        }
        setCapitalHoldSec(holdSec);
      } else if (L.capitalHoldSec !== 0) {
        setCapitalHoldSec(0);
      }

      // 5. Check incoming attack alert 10s timeout -> auto defense AI
      let alertActive = L.incomingAlert;
      if (alertActive && now >= alertActive.expiresAtMs && L.battle) {
        // 第九輪：玩家戰鬥進行中，來襲警報先延後，不開新戰鬥蓋掉正在打的這場
        setIncomingAlert({ ...alertActive, expiresAtMs: now + 5000 });
        alertActive = { ...alertActive, expiresAtMs: now + 5000 };
      } else if (alertActive && now >= alertActive.expiresAtMs) {
        // alertActive 是 let，閉包內 narrowing 會失效，先收進 const 再用
        const active = alertActive;
        const targetNode = L.nodes.find((n) => n.id === active.nodeId);
        if (targetNode) {
          L.pushLog(`【自動防禦】${targetNode.name} 逾時未接管，自動防禦 AI 依預案迎戰！`);
          L.triggerBattle(
            targetNode,
            active.attackerFaction,
            active.attackerGeneralIds,
            active.attackerUnitId,
            active.attackerTroops,
            'yulin',
            true,
            true,
            active.fromNodeId
          );
        }
        setIncomingAlert(null);
        alertActive = null;
      }

      // 6. Check arrived marches
      const remaining: MarchOrder[] = [];
      let alertSetThisTick = false;
      for (const m of L.marches) {
        if (now >= m.arriveTimeMs) {
          // 第九輪：玩家戰鬥開著時，其他行軍抵達先排隊等這場打完，
          // 不另開戰鬥蓋掉／抹掉正在結算的戰鬥（援軍加入同一場除外，見下方玩家分支）。
          const openB = L.battle;
          const isReinforcement =
            openB && !openB.finished && openB.targetNodeId === m.toNodeId && openB.attackerFaction === m.owner && m.owner === L.playerFaction;
          if (openB && !isReinforcement && !m.isFake) {
            remaining.push({ ...m, arriveTimeMs: now + 3000 });
            continue;
          }
          if (m.isFake) {
            L.pushLog(`【聲東擊西】前往 ${m.toNodeId} 的疑兵抵達後消散。`);
            continue;
          }
          const target = L.nodes.find((n) => n.id === m.toNodeId);
          if (!target) continue;
          if (target.owner === m.owner) {
            // 調兵到友城：併入守軍（出兵時已從兵池扣除）
            setNodes((prev) =>
              prev.map((n) =>
                n.id === target.id
                  ? {
                      ...n,
                      garrisonTroops: {
                        ...n.garrisonTroops,
                        [m.unitId]: (n.garrisonTroops[m.unitId] || 0) + m.troops,
                      },
                    }
                  : n
              )
            );
            L.pushLog(`部隊抵達友城 ${target.name}，守軍 +${formatTroopsWithUnit(m.troops)}。`);
            // 第五輪：友軍行軍抵達，武將進駐該城、行軍標記清除
            setGenerals((prev) =>
              prev.map((g) =>
                m.generalIds.includes(g.id) ? { ...g, cityId: target.id, transfer: null } : g
              )
            );
          } else if (target.owner === L.playerFaction && m.owner !== L.playerFaction) {
            // 敵軍來襲：已有警報在等處理時不覆蓋舊警報（舊的會憑空消失），改由自動防禦立即迎戰
            if (alertActive || alertSetThisTick) {
              L.pushLog(`⚠️ 另一路${FACTION_META[m.owner].name} 軍同時兵臨 ${target.name}，自動防禦立即迎戰！`);
              L.triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, true, m.fromNodeId, encirclementSidesFor(L.marches, target.id, m.owner, m.fromNodeId), m.supplyCut ? 20 : 0, m.assignments);
            } else {
              setIncomingAlert({
                id: m.id,
                nodeId: target.id,
                nodeName: target.name,
                attackerFaction: m.owner,
                attackerGeneralIds: m.generalIds,
                attackerUnitId: m.unitId,
                attackerTroops: m.troops,
                expiresAtMs: now + 10000,
                fromNodeId: m.fromNodeId,
                attackerAssignments: m.assignments,
              });
              alertSetThisTick = true;
              L.pushLog(`⚠️ 【十秒警報】${FACTION_META[m.owner].name} 軍兵臨 ${target.name}！`);
            }
          } else if (m.owner === L.playerFaction) {
            // 第六輪：同一座城正在開戰、又是同一方進攻時，遲到的行軍直接加入同一場戰鬥當援軍，
            // 不再另開一場戰鬥（多面圍攻的第二路就是這樣會師的）
            const openBattle = L.battle;
            if (
              openBattle &&
              !openBattle.finished &&
              openBattle.targetNodeId === target.id &&
              openBattle.attackerFaction === m.owner
            ) {
              const members: BattleArmyMember[] =
                m.assignments && m.assignments.length > 0
                  ? m.assignments
                      .flatMap((a) => {
                        const g = L.generals.find((x) => x.id === a.generalId);
                        return g
                          ? [{ general: g, unitId: a.unitId, troops: Math.max(1, a.troops), formation: a.formation || m.formation }]
                          : [];
                      })
                  : m.generalIds
                      .map((gid) => L.generals.find((g) => g.id === gid))
                      .filter((g): g is General => Boolean(g))
                      .map((g, idx, arr) => ({
                        general: g,
                        unitId: m.unitId,
                        troops: Math.max(2000, Math.round(m.troops / arr.length)),
                        formation: m.formation,
                      }));
              if (members.length > 0) {
                const sidesNow = encirclementSidesFor(L.marches, target.id, m.owner, m.fromNodeId);
                const addedSides = Math.max(0, sidesNow - (openBattle.encirclementSides ?? 1));
                setBattle((prev) =>
                  prev ? addBattleReinforcements(prev, 'attacker', m.owner, members, addedSides) : prev
                );
                L.pushLog(`【援軍會師】${members.map((x) => x.general.name).join('、')} 抵達 ${target.name}，加入正在進行的戰鬥！`);
              }
            } else {
              L.triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, false, m.fromNodeId, encirclementSidesFor(L.marches, target.id, m.owner, m.fromNodeId), m.supplyCut ? 20 : 0, m.assignments);
            }
          } else {
            L.triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, true, m.fromNodeId, encirclementSidesFor(L.marches, target.id, m.owner, m.fromNodeId), m.supplyCut ? 20 : 0, m.assignments);
          }
        } else {
          remaining.push(m);
        }
      }
      setMarches(remaining);

      // 7. AI march in Battle Royale (every 22s) — 第四輪重寫：
      // 舊寫法全場 22 秒只出一支隨機 1500 民兵，難怪實測 6 分鐘看起來像沒動。
      // 新寫法：每個 AI 勢力每 22 秒各決策一次（utils/ai.ts 的 chooseAiMarch），
      // 目標按「最近／最弱優先」評分：中立弱城 > 玩家弱城 > 其他 AI 弱城，
      // 兵力按目標守軍 scaling，不再固定 1500；沒目標就增援自己最弱的城。
      // 計時器本身（brSecRef＋latestRef）是上一輪修好的，這裡只換決策。
      if (secCounter % 22 === 0 && cfg.fillWithAi) {
        const newMarches: MarchOrder[] = [];
        for (const aiFaction of brFactions) {
          if (aiFaction === L.playerFaction) continue;
          if (!L.nodes.some((n) => n.owner === aiFaction)) continue;
          // 停戰／同盟期間不進攻玩家城池；免戰保護期內只打中立城
          const atPeaceWithPlayer = L.relations.some(
            (r) =>
              (r.status === 'truce' || r.status === 'ally') &&
              ((r.factionA === aiFaction && r.factionB === L.playerFaction) ||
                (r.factionB === aiFaction && r.factionA === L.playerFaction)) &&
              (r.untilMs === undefined || now < r.untilMs)
          );
          const decision = chooseAiMarch({
            nodes: L.nodes,
            generals: L.generals,
            aiFaction,
            playerFaction: L.playerFaction,
            allowAttackPlayer: protSec === 0 && !atPeaceWithPlayer && difficultyParams(cfg.difficulty).aiAttacksPlayer,
            difficulty: cfg.difficulty,
          });
          if (decision) {
            const from = L.nodes.find((n) => n.id === decision.fromId);
            const to = L.nodes.find((n) => n.id === decision.toId);
            if (!from || !to) continue;
            // 第六輪：AI 行軍也帶多位武將（前 2 名），抵達後同一場戰鬥一起上
            const aiGens = pickBestAiGenerals(L.generals, aiFaction, difficultyParams(cfg.difficulty).aiGeneralsPerAttack);
            const unitId = pickAiUnitId(from);
            const targetGarrison = garrisonTotal(to);
            const troops = Math.round(Math.max(15000, Math.min(35000, Math.round(targetGarrison * 1.1) + 5000)) * difficultyParams(cfg.difficulty).aiTroopMult);
            newMarches.push({
              id: `ai_m_${now}_${aiFaction}`,
              fromNodeId: from.id,
              toNodeId: to.id,
              owner: aiFaction,
              generalIds: aiGens.map((g) => g.id),
              unitId,
              troops,
              formation: 'yulin',
              startTimeMs: now,
              arriveTimeMs: now + 20000,
            });
            L.pushLog(
              `【AI 動向】${FACTION_META[aiFaction].name} 軍開赴 ${to.name}（${formatTroopsWithUnit(troops)}，${decision.reason}）。`
            );
          } else {
            // 沒目標可打：增援自己最弱的城（行軍抵達友城會併入守軍）
            const reinforce = chooseAiReinforce({ nodes: L.nodes, aiFaction });
            if (reinforce) {
              const to = L.nodes.find((n) => n.id === reinforce.toId);
              newMarches.push({
                id: `ai_r_${now}_${aiFaction}`,
                fromNodeId: reinforce.fromId,
                toNodeId: reinforce.toId,
                owner: aiFaction,
                generalIds: [],
                unitId: reinforce.unitId,
                troops: reinforce.troops,
                formation: 'yulin',
                startTimeMs: now,
                arriveTimeMs: now + 15000,
              });
              L.pushLog(
                `【AI 動向】${FACTION_META[aiFaction].name} 軍調兵 ${formatTroopsWithUnit(reinforce.troops)} 增援 ${to?.name ?? '己方城池'}。`
              );
            }
          }
        }
        if (newMarches.length > 0) setMarches((prev) => [...prev, ...newMarches]);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [config, winnerBanner]);

  if (!config || !playerEcon) {
    return <Lobby onStartGame={handleStartGame} />;
  }

  // ===== ACTIONS =====
  const consumeAp = (cost = 1): boolean => {
    if (playerEcon.actionPoints < cost) {
      pushLog(
        config.mode === 'battle_royale' ? '政令點不足！請稍候恢復。' : '政令點不足！請結束本回合。'
      );
      return false;
    }
    setEconomies((prev) => ({
      ...prev,
      [playerFaction]: {
        ...prev[playerFaction],
        actionPoints: prev[playerFaction].actionPoints - cost,
      },
    }));
    return true;
  };

  const handleDomestic = (type: 'tax' | 'food' | 'repair' | 'rest' | 'feast' | 'scout') => {
    if (!selectedNode) return;
    // 犒賞先檢查糧草再扣政令點（糧不夠不扣點）
    if (type === 'feast' && playerEcon.food < 100) {
      pushLog('糧草不足 100，無法犒賞三軍。');
      return;
    }
    // 修城先檢查城防：滿 HP 或根本沒有城防時不扣政令點（舊寫法滿血照樣扣 1 點）
    if (type === 'repair') {
      if (selectedNode.maxGateHp <= 0 && selectedNode.maxWallHp <= 0) {
        pushLog(`【修城】${selectedNode.name} 沒有城門／城牆可修。`);
        return;
      }
      if (selectedNode.gateHp >= selectedNode.maxGateHp && selectedNode.wallHp >= selectedNode.maxWallHp) {
        pushLog(`【修城】${selectedNode.name} 城防已完好，無需修城。`);
        return;
      }
    }
    if (!consumeAp(1)) return;

    const topZheng = Math.max(50, ...ownedPlayerGenerals.map((g) => g.stats.zheng));

    if (type === 'tax') {
      const gain = Math.round(180 + topZheng * 2.5);
      setEconomies((p) => ({
        ...p,
        [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold + gain },
      }));
      pushLog(`【徵稅】依最高政治值(${topZheng}) 獲得 ${gain} 金幣。`);
    } else if (type === 'food') {
      const gain = Math.round(200 + topZheng * 2.5);
      setEconomies((p) => ({
        ...p,
        [playerFaction]: { ...p[playerFaction], food: p[playerFaction].food + gain },
      }));
      pushLog(`【屯糧】獲得 ${gain} 糧草。`);
    } else if (type === 'repair') {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === selectedNode.id
            ? {
                ...n,
                gateHp: Math.min(n.maxGateHp, n.gateHp + 8000),
                wallHp: Math.min(n.maxWallHp, n.wallHp + 12000),
              }
            : n
        )
      );
      pushLog(`【修城】${selectedNode.name} 城門 +8000 HP、城牆 +12000 HP。`);
    } else if (type === 'rest') {
      setGenerals((prev) =>
        prev.map((g) =>
          g.owned && g.faction === playerFaction
            ? { ...g, stamina: Math.min(g.maxStamina, g.stamina + 35), restTurns: 0 }
            : g
        )
      );
      pushLog(`【駐城休整】全軍武將恢復體力 +35。`);
    } else if (type === 'feast') {
      setEconomies((p) => ({
        ...p,
        [playerFaction]: { ...p[playerFaction], food: p[playerFaction].food - 100 },
      }));
      setGenerals((prev) =>
        prev.map((g) =>
          g.owned && g.faction === playerFaction
            ? { ...g, stamina: Math.min(g.maxStamina, g.stamina + 25), loyalty: Math.min(100, g.loyalty + 5) }
            : g
        )
      );
      pushLog(`【犒賞三軍】消耗 100 糧，全軍武將體力 +25、士氣 +20。`);
    } else if (type === 'scout') {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === selectedNode.id
            ? config.mode === 'battle_royale'
              ? { ...n, scoutedUntilMs: Date.now() + 120000 }
              : { ...n, scoutedUntilTurn: turn + 3 }
            : n
        )
      );
      const total = Object.values(selectedNode.garrisonTroops).reduce((s, v) => s + v, 0);
      pushLog(`【偵察】${selectedNode.name} 守軍兵力約 ${formatTroopsWithUnit(total)}。`);
    }
  };

  // 第五輪：武將調動（只調人、不帶大部隊）：選任意一座城，沿路走過去。
  // 例如諸葛亮在長安，要去許昌：長安→潼關→洛陽→許昌，3 回合後到；路上不能同時出征。
  const handleTransferGeneral = (generalId: string, destCityId: string) => {
    const gen = generals.find((g) => g.id === generalId);
    if (!gen || !gen.owned || gen.faction !== playerFaction) return;
    if (!gen.cityId) {
      pushLog(`【調動】${gen.name} 目前未駐守任何城池，無法調動。`);
      return;
    }
    if (gen.cityId === destCityId) {
      pushLog(`【調動】${gen.name} 已經在${nodes.find((n) => n.id === destCityId)?.name ?? ''}。`);
      return;
    }
    if (gen.transfer) {
      pushLog(`【調動】${gen.name} 正在行軍中，等他先抵達再調。`);
      return;
    }
    if (gen.restTurns > 0) {
      pushLog(`【調動】${gen.name} 休養中（剩 ${gen.restTurns} 回合），不能調動。`);
      return;
    }
    const path = findCityPath(nodes, gen.cityId, destCityId);
    if (!path) {
      pushLog(`【調動】${gen.name} 所在城與目的地之間沒有道路相連。`);
      return;
    }
    if (config.mode === 'quick' && !consumeAp(1)) return;
    // 第八輪：調動中的武將自動取消出征勾選，不再鎖死勾選框擋整隊
    setMarchGenIds((prev) => prev.filter((id) => id !== gen.id));
    const fromName = nodes.find((n) => n.id === gen.cityId)?.name ?? '';
    const destName = nodes.find((n) => n.id === destCityId)?.name ?? '';
    const pathNames = path.map((id) => nodes.find((n) => n.id === id)?.name || id).join('→');
    if (config.mode === 'battle_royale') {
      const sec = transferSeconds(path);
      setGenerals((prev) =>
        prev.map((g) =>
          g.id === gen.id
            ? {
                ...g,
                transfer: {
                  fromCityId: gen.cityId!,
                  toCityId: destCityId,
                  path,
                  arriveAtMs: Date.now() + sec * 1000,
                },
              }
            : g
        )
      );
      pushLog(`【調動】${gen.name} 從${fromName}前往${destName}（${pathNames}），約 ${sec} 秒後抵達。`);
    } else {
      const turns = transferTurns(path);
      setGenerals((prev) =>
        prev.map((g) =>
          g.id === gen.id
            ? {
                ...g,
                transfer: {
                  fromCityId: gen.cityId!,
                  toCityId: destCityId,
                  path,
                  arriveTurn: turn + turns,
                },
              }
            : g
        )
      );
      pushLog(`【調動】${gen.name} 從${fromName}前往${destName}（${pathNames}），${turns} 回合後抵達。`);
    }
  };

  // 第五輪：調度抵達結算——人進目的城、隨行兵力進駐目的城守軍（快速＋大亂鬥共用）。
  // 注意：呼叫端要放在其他 setGenerals 功能更新之前，否則整包寫入會蓋掉休養／體力遞減。
  const settleArrivedTransfers = (
    gens: General[],
    atTurn: number,
    atMs: number,
    mode: 'quick' | 'battle_royale',
    nodeList: MapNode[]
  ) => {
    const { generals: nextGens, arrived } = settleTransfers(gens, atTurn, atMs, mode, nodeList);
    if (arrived.length === 0) return;
    setGenerals(nextGens);
    latestRef.current.generals = nextGens;
    setNodes((prev) =>
      prev.map((n) => {
        const inc = arrived.filter((a) => a.destCityId === n.id && a.unitId && (a.troops ?? 0) > 0);
        if (inc.length === 0) return n;
        const garrison = { ...n.garrisonTroops };
        for (const a of inc) garrison[a.unitId!] = (garrison[a.unitId!] || 0) + (a.troops ?? 0);
        return { ...n, garrisonTroops: garrison };
      })
    );
    for (const a of arrived) {
      const destName = nodeList.find((n) => n.id === a.destCityId)?.name ?? '';
      pushLog(
        `【調動抵達】${a.general.name} 已抵達${destName}。${
          a.unitId && (a.troops ?? 0) > 0 ? `隨行 ${formatTroopsWithUnit(a.troops ?? 0)} 進駐守軍。` : ''
        }`
      );
    }
  };

  // 第十輪進攻流程：按「我要進攻」先選將選兵（AttackSetupModal），
  // 按「進攻○○」才走到這裡；逐將兵種兵力照選擇扣兵、出兵、進戰場，不平分不換兵種。
  const handleLaunchAttack = (
  originNode: MapNode,
  targetNode: MapNode,
  assignments: AttackAssignment[],
  formation: FormationId,
  bypass: boolean,
  extras?: { siegeEngineId?: string; shipTypeId?: string }
  ) => {
  if (originNode.owner!== playerFaction || targetNode.owner === playerFaction) return;
  if (
  config.mode === 'battle_royale' &&
  newbieProtRemainingSec > 0 &&
  targetNode.owner!== 'neutral'
  ) {
  pushLog(`免戰保護期剩餘 ${newbieProtRemainingSec} 秒，暫不可攻擊其他玩家城池！`);
  return;
  }
  const bypassAll = bypass || chencangReady;
  if (
  targetNode.type === 'pass' &&
  targetNode.owner!== 'neutral' &&
  !bypassAll
  ) {
  pushLog('關隘封鎖中！需先攻破關隘或使用「暗度陳倉」。');
  return;
  }
  const validation = validateAttackAssignments({
  assignments,
  origin: originNode,
  target: targetNode,
  generals: ownedPlayerGenerals,
  nodes,
  troopPool: playerEcon.troopPool,
  });
  if (!validation.ok) {
  for (const err of validation.errors) pushLog(`【進攻${targetNode.name}】${err}`);
  return;
  }
  const gens = assignments
  .map((a) => ownedPlayerGenerals.find((g) => g.id === a.generalId))
  .filter((g): g is General => Boolean(g));
  const totalTroops = validation.totalTroops;
  // 第十三輪：可從主城經我方城池出征（成都→劍閣→漢中→長安），
  // 中途不能穿敵城；距離照路線格數算糧耗與行軍時間。
  const attackPath = findAttackPath(nodes, originNode.id, targetNode.id, playerFaction, borrowFactions);
  if (!attackPath) {
  pushLog(`【進攻${targetNode.name}】從${originNode.name}沒有經我方城池的路線，先打下中間的據點才能進攻。`);
  return;
  }
  const attackDistance = attackPath.length - 1;
  const routeNames = attackPath.map((id) => nodes.find((n) => n.id === id)?.name ?? id).join('→');
  const supply = supplyStatus({ troops: totalTroops, distance: attackDistance, food: playerEcon.food});
  const siegeEngine = SIEGE_ENGINES.find((e) => e.id === extras?.siegeEngineId);
  if (siegeEngine && playerEcon.gold < siegeEngine.costGold) { pushLog(`【攻城器械】金幣不足建造${siegeEngine.name}（需 ${siegeEngine.costGold} 金）。`); return; }
  if (!consumeAp(1)) return;
  setAttackSetup(null);
  if (siegeEngine) setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: prev[playerFaction].gold - siegeEngine.costGold } }));
  setEconomies((prev) => {
  const pool = {...prev[playerFaction].troopPool};
  for (const [unitId, sum] of Object.entries(validation.troopsByUnit)) {
  pool[unitId] = Math.max(0, (pool[unitId] || 0) - sum);
  }
  return {
  ...prev,
  [playerFaction]: {
  ...prev[playerFaction],
  food: Math.max(0, prev[playerFaction].food - supply.foodCost),
  troopPool: pool,
  },
  };
  });
  setNodes((prev) =>
  prev.map((n) => {
  if (n.id!== originNode.id) return n;
  const garrison = {...n.garrisonTroops};
  for (const [unitId, sum] of Object.entries(validation.troopsByUnit)) {
  garrison[unitId] = Math.max(0, (garrison[unitId] || 0) - sum);
  }
  return {...n, garrisonTroops: garrison};
  })
  );
  pushLog(`【糧道】${supply.desc}${supply.moralePenalty > 0? ` 全軍士氣 -${supply.moralePenalty}。`: ''}`);
  if (chencangReady) setChencangReady(false);

  const hasMuniu = (playerEcon.troopPool['t3_muniuliuma'] || 0) >= 2000;
  let stamCost = 8 + (bypass? 25: 0);
  if (weather === 'winter') stamCost = Math.round(stamCost * 1.5);
  if (hasMuniu) stamCost = Math.round(stamCost * 0.6);
  const genIdSet = new Set(gens.map((g) => g.id));
  const assignmentByGen = new Map(assignments.map((a) => [a.generalId, a]));
  const detail = assignments
  .map((a) => {
  const g = gens.find((x) => x.id === a.generalId);
  return `${g?.name}帶${formatTroopsWithUnit(a.troops)}${UNIT_MAP[a.unitId]?.name}`;
  })
  .join('、');
  pushLog(`【進攻${targetNode.name}】${detail}，總兵力 ${formatTroopsWithUnit(totalTroops)}${attackDistance > 1 ? `，路線 ${routeNames}（${attackDistance} 格）` : ''}。`);
  setMarchGenIds((prev) => prev.filter((id) =>!genIdSet.has(id)));

  if (config.mode === 'battle_royale') {
  const categories = assignments.map((a) => UNIT_MAP[a.unitId]?.category);
  let sec = categories.every((c) => c === 'cavalry')
  ? 15
  : categories.some((c) => c === 'siege')
  ? 35
  : 20;
  sec = sec * attackDistance; // 第十三輪：從主城遠征照格數拉長行軍時間
  if (formation === 'changshe') sec = Math.round(sec * 0.7);
  if (bypass && gens.some((g) => g.id === 'dengai')) sec = Math.round(sec * 0.5);
  const now = Date.now();
  const marchId = `m_${now}`;
  setGenerals((prev) =>
  prev.map((g) => {
  if (!genIdSet.has(g.id)) return g;
  const a = assignmentByGen.get(g.id)!;
  return {
  ...g,
  stamina: Math.max(0, g.stamina - stamCost),
  transfer: {
  fromCityId: originNode.id,
  toCityId: targetNode.id,
  path: attackPath,
  arriveAtMs: now + sec * 1000,
  unitId: a.unitId,
  troops: a.troops,
  },
  };
  })
  );
  const first = assignments[0];
  setMarches((prev) => [
  ...prev,
  {
  id: marchId,
  fromNodeId: originNode.id,
  toNodeId: targetNode.id,
  owner: playerFaction,
  generalIds: gens.map((g) => g.id),
  unitId: first.unitId,
  troops: totalTroops,
  formation,
  startTimeMs: now,
  arriveTimeMs: now + sec * 1000,
  bypassPass: bypass,
  distance: attackDistance,
  supplyCut:!supply.ok,
  assignments: assignments.map((a) => ({...a, formation})),
  },
  ]);
  broadcastWs({
  type: 'march',
  id: marchId,
  fromNodeId: originNode.id,
  toNodeId: targetNode.id,
  owner: playerFaction,
  generalIds: gens.map((g) => g.id),
  unitId: first.unitId,
  troops: totalTroops,
  formation,
  assignments,
  startTimeMs: now,
  arriveTimeMs: now + sec * 1000,
  });
  playSound('march');
  pushLog(`【出征】${detail}，開赴 ${targetNode.name}（預計 ${sec} 秒抵達，抵達後照選擇的部隊開戰）。`);
  } else {
  setGenerals((prev) =>
  prev.map((g) =>
  genIdSet.has(g.id)? {...g, stamina: Math.max(0, g.stamina - stamCost)}: g
  )
  );
  const sides = quickEncirclementSides(nodes, targetNode.id, playerFaction, originNode.id);
  triggerBattle(
  targetNode,
  playerFaction,
  gens.map((g) => g.id),
  assignments[0].unitId,
  totalTroops,
  formation,
  true,
  false,
  originNode.id,
  sides,
  supply.moralePenalty,
  assignments.map((a) => ({...a, formation}))
  );
  if (extras?.siegeEngineId || extras?.shipTypeId) setBattle((prev) => prev ? { ...prev, siegeEngineId: extras.siegeEngineId, shipTypeId: extras.shipTypeId } : prev);
  }
  };

  launchAttackRef.current = handleLaunchAttack;

  const handleLaunchMarch = (targetNode: MapNode) => {
    if (!selectedNode || selectedNode.owner !== playerFaction) return;
    if (
      config.mode === 'battle_royale' &&
      newbieProtRemainingSec > 0 &&
      targetNode.owner !== 'neutral' &&
      targetNode.owner !== playerFaction
    ) {
      pushLog(`免戰保護期剩餘 ${newbieProtRemainingSec} 秒，暫不可攻擊其他玩家城池！`);
      return;
    }

    // Check pass blockade unless bypassPass (暗度陳倉)：看目標城是否為敵方關隘
    // （敵方關隘只能用暗度陳倉打／繞過；中立關隘照常進攻）
    const bypass = bypassPass || chencangReady;
    if (
      targetNode.type === 'pass' &&
      targetNode.owner !== playerFaction &&
      targetNode.owner !== 'neutral' &&
      !bypass
    ) {
      pushLog('關隘封鎖中！需先攻破關隘或使用「暗度陳倉」。');
      return;
    }

    // 第六輪：打一座城可以帶多位武將——出征隊伍 = 勾選的武將（最多 5 位），
    // 兵力在隊伍裡平分；每位武將都要通過第五輪的單一位置檢查（在別處／行軍中的不能加入）。
    const selectedGens = marchGenIds
      .map((id) => ownedPlayerGenerals.find((g) => g.id === id))
      .filter((g): g is General => Boolean(g));
    // 第八輪：行軍中／不在此城的武將自動剔除並取消勾選，不擋其他武將出征
    // （舊版一人行軍中整隊被擋，勾選框還停用無法取消，抵達後仍鎖）。
    const blockedGens = selectedGens.filter(
      (g) => generalMarchBlockReason(g, selectedNode.id, nodes, turn, nowMs, config.mode) !== null
    );
    if (blockedGens.length > 0) {
      setMarchGenIds((prev) => prev.filter((id) => !blockedGens.some((g) => g.id === id)));
      for (const g of blockedGens) {
        pushLog(`【出征】${g.name}：${generalMarchBlockReason(g, selectedNode.id, nodes, turn, nowMs, config.mode)}，已自動取消勾選，其餘武將照常出征。`);
      }
    }
    const availableGens = selectedGens.filter((g) => !blockedGens.includes(g));
    const gens =
      availableGens.length > 0
        ? availableGens
        : ownedPlayerGenerals.filter(
            (g) => generalMarchBlockReason(g, selectedNode.id, nodes, turn, nowMs, config.mode) === null
          ).slice(0, 1);
    if (gens.length === 0) {
      pushLog('沒有可用武將出征！（勾選的武將都在行軍中或不在此城）');
      return;
    }
    // 第八輪：出征兵種以出發城實際守軍為準，選的兵種城內沒有就改用城內最多的兵種並提示，
    // 不再畫面選短弓兵、戰場變輕步兵（select 顯示與 state 不一致）。
    const effUnitId =
      (selectedNode.garrisonTroops[marchUnitId] || 0) > 0
        ? marchUnitId
        : Object.entries(selectedNode.garrisonTroops).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1])[0]?.[0] || marchUnitId;
    if (effUnitId !== marchUnitId) {
      pushLog(`【出征】${selectedNode.name} 城內沒有${UNIT_MAP[marchUnitId]?.name ?? marchUnitId}，改派城內${UNIT_MAP[effUnitId]?.name ?? effUnitId}出征。`);
      setMarchUnitId(effUnitId);
    }
    const available = playerEcon.troopPool[effUnitId] || 0;
    // 出征兵力同時受總兵池與出發城守軍限制：部隊是從該城實際開出去的，
    // 不能只扣總池、讓出發城守軍永遠不變（實測漢中恆 2300 就是這個缺口）
    const garrisonAvailable = selectedNode.garrisonTroops[effUnitId] || 0;
    const totalCap = gens.reduce((s, g) => s + getCommandCap(g), 0);
    const troops = Math.min(available, garrisonAvailable, marchTroops, totalCap);
    if (troops < 2000) {
      pushLog(
        garrisonAvailable < 2000
          ? `${selectedNode.name} 城內 ${UNIT_MAP[effUnitId]?.name} 守軍僅 ${formatTroopsWithUnit(garrisonAvailable)}，不足出兵（請先調兵或徵兵入城）。`
          : `總兵力池中 ${UNIT_MAP[effUnitId]?.name} 兵力不足（目前 ${formatTroopsWithUnit(available)}）。請先徵兵！`
      );
      return;
    }
    if (troops < marchTroops) {
      const reasons: string[] = [];
      if (garrisonAvailable < marchTroops) reasons.push(`城內${UNIT_MAP[effUnitId]?.name}守軍僅 ${formatTroopsWithUnit(garrisonAvailable)}`);
      if (available < marchTroops) reasons.push(`總兵池僅 ${formatTroopsWithUnit(available)}`);
      if (totalCap < marchTroops) reasons.push(`武將統兵上限合計 ${formatTroopsWithUnit(totalCap)}`);
      pushLog(`【出征】原定出兵 ${formatTroopsWithUnit(marchTroops)}${UNIT_MAP[effUnitId]?.name}，因${reasons.join('、')}，實際出兵 ${formatTroopsWithUnit(troops)}。`);
    } else {
      pushLog(`【出征】派 ${formatTroopsWithUnit(troops)}${UNIT_MAP[effUnitId]?.name} 出征。`);
    }
    const genNames = gens.map((g) => g.name).join('、');
    // 第七輪糧道：距離越遠耗糧越多；糧不足士氣受影響（與劫糧道/圍城斷糧同一套糧食帳）
    const supplyDistance = targetNode.owner === playerFaction ? Math.max(1, (findCityPath(nodes, selectedNode.id, targetNode.id)?.length ?? 2) - 1) : 1;
    const supply = supplyStatus({ troops, distance: supplyDistance, food: playerEcon.food });
    if (!consumeAp(1)) return;
    setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], food: Math.max(0, prev[playerFaction].food - supply.foodCost) } }));
    pushLog(`【糧道】${supply.desc}${supply.moralePenalty > 0 ? ` 全軍士氣 -${supply.moralePenalty}。` : ''}`);

    // 出兵當下從總兵力池扣除（結算時生還者歸隊，不再重複扣），同時扣出發城守軍
    setEconomies((prev) => ({
      ...prev,
      [playerFaction]: {
        ...prev[playerFaction],
        troopPool: {
          ...prev[playerFaction].troopPool,
          [effUnitId]: Math.max(0, (prev[playerFaction].troopPool[effUnitId] || 0) - troops),
        },
      },
    }));
    setNodes((prev) =>
      prev.map((n) =>
        n.id === selectedNode.id
          ? {
              ...n,
              garrisonTroops: {
                ...n.garrisonTroops,
                [effUnitId]: Math.max(0, (n.garrisonTroops[effUnitId] || 0) - troops),
              },
            }
          : n
      )
    );
    // 暗度陳倉戰略計謀用掉一次就消耗（勾選框的 +25 體照算）
    if (chencangReady) setChencangReady(false);

    // Stamina cost: 8 per node (+25 if 暗度陳倉, ×1.5 in winter, ×0.6 if 木牛流馬 in pool)
    const hasMuniu = (playerEcon.troopPool['t3_muniuliuma'] || 0) >= 2000;
    let stamCost = 8 + (bypassPass ? 25 : 0);
    if (weather === 'winter') stamCost = Math.round(stamCost * 1.5);
    if (hasMuniu) stamCost = Math.round(stamCost * 0.6);

    const genIdSet = new Set(gens.map((g) => g.id));
    setGenerals((prev) =>
      prev.map((g) => (genIdSet.has(g.id) ? { ...g, stamina: Math.max(0, g.stamina - stamCost) } : g))
    );

    // 出征後取消這批武將的勾選（行軍中不可再選，抵達後要重新勾）
    setMarchGenIds((prev) => prev.filter((id) => !genIdSet.has(id)));
    if (config.mode === 'battle_royale') {
      const uDef = UNIT_MAP[effUnitId];
      let sec = uDef.category === 'cavalry' ? 15 : uDef.category === 'siege' ? 35 : 20;
      if (marchFormation === 'changshe') sec = Math.round(sec * 0.7);
      if (bypassPass && gens.some((g) => g.id === 'dengai')) sec = Math.round(sec * 0.5);
      const now = Date.now();
      const marchId = `m_${now}`;
      // 第五輪：出征期間武將標記為行軍中（人在路上），不能同時被選去別處打仗；
      // 抵達後（大亂鬥計時器第 6 段）才回到目的城，戰敗生還者歸隊時也回出發城。
      // 第六輪：多武將出征時每位武將各帶一份兵（總兵平分），行軍中都不能再被選用。
      const perGenTroops = Math.max(2000, Math.floor(troops / gens.length));
      setGenerals((prev) =>
        prev.map((g) =>
          genIdSet.has(g.id)
            ? {
                ...g,
                transfer: {
                  fromCityId: selectedNode.id,
                  toCityId: targetNode.id,
                  path: [selectedNode.id, targetNode.id],
                  arriveAtMs: now + sec * 1000,
                  unitId: effUnitId,
                  troops: perGenTroops,
                },
              }
            : g
        )
      );
      setMarches((prev) => [
        ...prev,
        {
          id: marchId,
          fromNodeId: selectedNode.id,
          toNodeId: targetNode.id,
          owner: playerFaction,
          generalIds: gens.map((g) => g.id),
          unitId: effUnitId,
          troops,
          formation: marchFormation,
          startTimeMs: now,
          arriveTimeMs: now + sec * 1000,
          bypassPass: bypass,
          distance: supplyDistance,
          supplyCut: !supply.ok,
        },
      ]);
      // 第四輪：行軍廣播給同房玩家＋出征音效
      broadcastWs({
        type: 'march',
        id: marchId,
        fromNodeId: selectedNode.id,
        toNodeId: targetNode.id,
        owner: playerFaction,
        generalIds: gens.map((g) => g.id),
        unitId: effUnitId,
        troops,
        formation: marchFormation,
        startTimeMs: now,
        arriveTimeMs: now + sec * 1000,
      });
      playSound('march');
      pushLog(`【出征】${genNames} 率 ${formatTroopsWithUnit(troops)}${uDef.name} 開赴 ${targetNode.name}（預計 ${sec} 秒抵達）。`);
    } else {
      // Quick mode: immediate battle if enemy/neutral
      if (targetNode.owner === playerFaction) {
        // 第五輪：調兵到友城不再瞬移——武將率兵沿路走，抵達回合才進駐目的城。
        // 兵已從出發城扣掉，放在 transfer 裡帶著走；回合結束時抵達才加進目的城守軍。
        const path = findCityPath(nodes, selectedNode.id, targetNode.id) || [selectedNode.id, targetNode.id];
        const turns = transferTurns(path);
        const perGenTroops = Math.max(2000, Math.floor(troops / gens.length));
        setGenerals((prev) =>
          prev.map((g) =>
            genIdSet.has(g.id)
              ? {
                  ...g,
                  transfer: {
                    fromCityId: selectedNode.id,
                    toCityId: targetNode.id,
                    path,
                    arriveTurn: turn + turns,
                    unitId: effUnitId,
                    troops: perGenTroops,
                  },
                }
              : g
          )
        );
        const pathNames = path.map((id) => nodes.find((n) => n.id === id)?.name || id).join('→');
        pushLog(
          `【調兵】${genNames} 率 ${formatTroopsWithUnit(troops)} 移駐 ${targetNode.name}，${pathNames}，${turns} 回合後抵達。`
        );
      } else {
        // 第六輪：快速遊戲圍攻面數 = 出發城＋目標城周邊同勢力友城數
        const sides = quickEncirclementSides(nodes, targetNode.id, playerFaction, selectedNode.id);
        triggerBattle(
          targetNode,
          playerFaction,
          gens.map((g) => g.id),
          effUnitId,
          troops,
          marchFormation,
          true,
          false,
          selectedNode.id,
          sides,
          supply.moralePenalty
        );
      }
    }
  };

  // End Turn (Quick Mode)
  const handleEndQuickTurn = () => {
    const nextTurn = turn + 1;
    setTurn(nextTurn);

    // 3b（第五輪，先於休養遞減）：調度抵達——回合數到了的武將進駐目的城
    settleArrivedTransfers(generals, nextTurn, Date.now(), 'quick', nodes);

    // 1. Weather & Random Event every 3 turns
    let nextWeather = weather;
    if (nextTurn % 3 === 1) {
      nextWeather = WEATHERS[Math.floor(Math.random() * WEATHERS.length)];
      setWeather(nextWeather);
      const ev = RANDOM_EVENT_TEMPLATES[Math.floor(Math.random() * RANDOM_EVENT_TEMPLATES.length)];
      setActiveEvent({ ...ev, remainingTurns: 2 });
      pushLog(`【天氣切換】${SEASON_NAMES[seasonForTurn(nextTurn)]}季・${WEATHER_INFO[nextWeather].name}（${seasonEffects(seasonForTurn(nextTurn), nextWeather).desc}）｜【突發詞條】${ev.name}：${ev.desc}`);
      if (ev.id === 'huatuo') {
        setGenerals((prev) => prev.map((g) => ({ ...g, stamina: Math.min(g.maxStamina, g.stamina + 30) })));
      } else if (ev.id === 'treasure') {
        setNodes((prev) =>
          prev.map((n, i) => (i === Math.floor(prev.length / 2) ? { ...n, hasTreasureBox: true } : n))
        );
      }
    } else if (activeEvent) {
      setActiveEvent(activeEvent.remainingTurns > 1 ? { ...activeEvent, remainingTurns: activeEvent.remainingTurns - 1 } : null);
    }

    // 2. Resource settlement & upkeep（先純算再一次寫入；糧草不足的 log 與體力懲罰在外面做）
    // 玉璽裝在 treasure 欄（不再與兵書搶 book 欄）；持有玉璽者每回合政令點 +1
    const hasYuxi = generals.some(
      (g) => g.owned && g.faction === playerFaction && g.equipment.treasure === 'yuxi'
    );
    const nextEcon = structuredClone(economies);
    const foodMult = activeEvent?.id === 'locust' ? 0.5 : 1.0;
    const seasonFx = seasonEffects(seasonForTurn(nextTurn), nextWeather);
    const winterUpkeep = Math.max(nextWeather === 'winter' ? 1.5 : 1.0, seasonFx.foodMult); // 第十一輪季節糧耗（冬×1.5、秋×0.8…）
    let playerFoodShort = false;
    let allyTradeGold = 0;
    for (const f of ['wei', 'shu', 'wu', 'qun'] as FactionId[]) {
      const econ = nextEcon[f];
      if (!econ) continue;
      const ownedCities = nodes.filter((n) => n.owner === f);
      let gIncome = 0;
      let fIncome = 0;
      for (const c of ownedCities) {
        gIncome += c.taxGold;
        fIncome += Math.round(c.taxFood * foodMult);
        // 第七輪城池建設收入：市場金、農田糧
        const be = buildingEffects(c.buildings);
        gIncome += be.goldPerTurn;
        fIncome += be.foodPerTurn;
      }
      // 挾天子：玩家持有獻帝所在城時，回合收入乘 EMPEROR_HOLDER_BONUS.taxMult
      if (f === playerFaction && holdsEmperor) {
        gIncome = Math.round(gIncome * EMPEROR_HOLDER_BONUS.taxMult);
      }
      // 同盟貿易：玩家有生效同盟時，每回合 +tradeBonus 金
      if (f === playerFaction) {
        const allyActive = relations.some(
          (r) =>
            r.status === 'ally' &&
            (r.factionA === playerFaction || r.factionB === playerFaction) &&
            r.untilTurn >= nextTurn
        );
        if (allyActive) {
          allyTradeGold = DIPLOMACY_EFFECTS.ally.tradeBonus;
          gIncome += allyTradeGold;
        }
      }
      // Upkeep
      const hasMuniu = (econ.troopPool['t3_muniuliuma'] || 0) >= 2000;
      let upkeep = 0;
      for (const [uid, cnt] of Object.entries(econ.troopPool)) {
        const uDef = UNIT_MAP[uid];
        if (uDef && cnt > 0) upkeep += Math.round((cnt / 10000) * uDef.upkeepFood * 10 * winterUpkeep);
      }
      if (hasMuniu) upkeep = Math.round(upkeep * 0.5);

      econ.gold += gIncome;
      econ.food = econ.food + fIncome - upkeep;
      if (econ.food < 0) {
        econ.food = 0;
        if (f === playerFaction) playerFoodShort = true;
      }
      econ.actionPoints = f === playerFaction && hasYuxi ? 4 : 3;
    }
    setEconomies(nextEcon);
    if (holdsEmperor) {
      pushLog(`【挾天子】持有天子，回合收入 ×${EMPEROR_HOLDER_BONUS.taxMult}。`);
    }
    if (allyTradeGold > 0) {
      pushLog(`【同盟貿易】與盟友貿易往來，本回合 +${allyTradeGold} 金。`);
    }
    if (playerFoodShort) {
      pushLog('⚠️ 糧草不足！全軍武將體力 -10！');
      setGenerals((gs) =>
        gs.map((g) => (g.faction === playerFaction ? { ...g, stamina: Math.max(0, g.stamina - 10) } : g))
      );
    }

    // 第七輪事件系統＋忠誠漂移/叛變（每4回合可能觸發事件）
    const r7Event = rollRound7Event(nextTurn);
    if (r7Event) {
      setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: Math.max(0, prev[playerFaction].gold + r7Event.gold), food: Math.max(0, prev[playerFaction].food + r7Event.food), reputation: Math.max(0, Math.min(100, (prev[playerFaction].reputation ?? 70) + r7Event.reputation)) } }));
      setGenerals((prev) => prev.map((g) => g.owned && g.faction === playerFaction ? { ...g, loyalty: Math.max(0, Math.min(100, g.loyalty + r7Event.loyalty)) } : g));
      if (r7Event.banditCity) {
        const pc = nodes.filter((n) => n.owner === playerFaction);
        const victim = pc[Math.floor(Math.random() * pc.length)];
        if (victim) setNodes((prev) => prev.map((n) => n.id === victim.id ? { ...n, garrisonTroops: Object.fromEntries(Object.entries(n.garrisonTroops).map(([k, v]) => [k, Math.max(0, Math.round(v * 0.9))])) } : n));
      }
      if (r7Event.id === 'general_joins') {
        const free = generals.find((g) => !g.owned && !g.capturedBy);
        if (free) setGenerals((prev) => prev.map((g) => g.id === free.id ? { ...g, owned: true, faction: playerFaction, loyalty: 85, cityId: nodes.find((n) => n.owner === playerFaction)?.id || null } : g));
      }
      pushLog(`【事件】${r7Event.name}：${r7Event.desc}（金${r7Event.gold >= 0 ? '+' : ''}${r7Event.gold} 糧${r7Event.food >= 0 ? '+' : ''}${r7Event.food} 忠誠${r7Event.loyalty >= 0 ? '+' : ''}${r7Event.loyalty} 名聲${r7Event.reputation >= 0 ? '+' : ''}${r7Event.reputation}）`);
    }
    {
      const rep = playerEcon.reputation ?? 70;
      // 先用目前快照算好誰叛逃（setState updater 是非同步的，log 不能靠它回填）
      const defectIds = new Set<string>();
      const defectNames: string[] = [];
      for (const g of generals) {
        if (!g.owned || g.faction !== playerFaction || g.capturedBy) continue;
        const loyalty = Math.max(0, Math.min(100, g.loyalty + loyaltyDrift({ loyalty: g.loyalty, reputation: rep })));
        if (shouldDefect(loyalty)) { defectIds.add(g.id); defectNames.push(g.name); }
      }
      setGenerals((prev) => prev.map((g) => {
        if (!g.owned || g.faction !== playerFaction || g.capturedBy) return g;
        const loyalty = Math.max(0, Math.min(100, g.loyalty + loyaltyDrift({ loyalty: g.loyalty, reputation: rep })));
        if (defectIds.has(g.id)) return { ...g, loyalty, owned: false, faction: 'qun' as const, cityId: null, transfer: null };
        return { ...g, loyalty };
      }));
      if (defectNames.length) pushLog(`💔【叛變】${defectNames.join('、')} 忠誠崩潰，叛逃離開我軍！`);
      const low = generals.filter((g) => g.owned && g.faction === playerFaction && g.loyalty < 40 && !defectIds.has(g.id));
      if (low.length) pushLog(`⚠️【忠誠】${low.map((g) => `${g.name}(${g.loyalty})`).join('、')} 忠誠偏低，有叛逃風險！犒賞或提高名聲可挽回。`);
    }

    // 3. Tick rest turns
    setGenerals((prev) =>
      prev.map((g) => ({
        ...g,
        restTurns: Math.max(0, g.restTurns - 1),
        stamina: g.restTurns === 1 ? Math.round(g.maxStamina * 0.5) : g.stamina,
      }))
    );

    // 4. AI opponent step — 第四輪重寫：AI 要可以移動。
    // 舊寫法：每勢力每回合只有 40% 機率動、隨機挑出發城、只找中立城或第一個鄰居，
    // 所以 13 回合只佔中立城、從不進攻玩家（實測證實）。
    // 新寫法：每個 AI 勢力每回合都用 utils/ai.ts 評分決策（最近／最弱優先），
    // 有值得打的目標就一定動，不再擲 40% 骰子；打玩家城時兵力按守軍 scaling，
    // 用最強武將＋該城最多的兵種；沒目標就調兵增援自己最弱的城。
    const aiFactions = Array.from(
      new Set(nodes.map((n) => n.owner).filter((f): f is FactionId => f !== 'neutral' && f !== playerFaction))
    );
    // 第八輪：一城一回合只歸一個勢力——AI 決策用工作副本，佔城立刻寫回副本，
    // 下一個 AI 看到的已是新歸屬，不再同回合吳佔汝南又魏佔汝南、日誌與地圖矛盾。
    let workingNodes = nodes.map((n) => ({ ...n, garrisonTroops: { ...n.garrisonTroops } }));
    for (const af of aiFactions) {
      // Check truce/ally with player
      const rel = relations.find(
        (r) =>
          ((r.factionA === af && r.factionB === playerFaction) ||
            (r.factionB === af && r.factionA === playerFaction)) &&
          r.untilTurn >= nextTurn
      );
      const decision = chooseAiMarch({
        nodes: workingNodes,
        generals,
        aiFaction: af,
        playerFaction,
        allowAttackPlayer: !rel && difficultyParams(config.difficulty).aiAttacksPlayer,
        difficulty: config.difficulty,
      });
      if (!decision) {
        // 沒目標可打：增援自己最弱的城（守軍真的搬過去，不是只寫 log）
        const reinforce = chooseAiReinforce({ nodes: workingNodes, aiFaction: af });
        if (reinforce) {
          const to = workingNodes.find((n) => n.id === reinforce.toId);
          setNodes((prev) =>
            prev.map((n) => {
              if (n.id === reinforce.fromId) {
                return {
                  ...n,
                  garrisonTroops: {
                    ...n.garrisonTroops,
                    [reinforce.unitId]: Math.max(0, (n.garrisonTroops[reinforce.unitId] || 0) - reinforce.troops),
                  },
                };
              }
              if (n.id === reinforce.toId) {
                return {
                  ...n,
                  garrisonTroops: {
                    ...n.garrisonTroops,
                    [reinforce.unitId]: (n.garrisonTroops[reinforce.unitId] || 0) + reinforce.troops,
                  },
                };
              }
              return n;
            })
          );
          workingNodes = workingNodes.map((n) => {
            if (n.id === reinforce.fromId) return { ...n, garrisonTroops: { ...n.garrisonTroops, [reinforce.unitId]: Math.max(0, (n.garrisonTroops[reinforce.unitId] || 0) - reinforce.troops) } };
            if (n.id === reinforce.toId) return { ...n, garrisonTroops: { ...n.garrisonTroops, [reinforce.unitId]: (n.garrisonTroops[reinforce.unitId] || 0) + reinforce.troops } };
            return n;
          });
          pushLog(`【AI 動向】${FACTION_META[af].name} 軍調兵 ${formatTroopsWithUnit(reinforce.troops)} 增援 ${to?.name ?? '己方城池'}。`);
        }
        continue;
      }
      const target = workingNodes.find((n) => n.id === decision.toId);
      const from = workingNodes.find((n) => n.id === decision.fromId);
      if (!target || !from) continue;
      if (target.owner === 'neutral') {
        workingNodes = workingNodes.map((n) =>
          n.id === target.id ? { ...n, owner: af, garrisonTroops: { t1_militia: 12000 } } : n
        );
        setNodes((prev) =>
          prev.map((n) => (n.id === target.id && n.owner === 'neutral' ? { ...n, owner: af, garrisonTroops: { t1_militia: 12000 } } : n))
        );
        pushLog(`【AI 動向】${FACTION_META[af].name} 軍佔領了中立據點 ${target.name}。`);
      } else {
        // 進攻玩家或其他 AI 的城：真的開戰（自動攻方、玩家手動防守），
        // 兵力按目標守軍 scaling，最強武將領軍，不再固定 1800 民兵
        // 第六輪：AI 攻城也帶多位武將（前 2 名），圍攻面數按目標周邊同勢力友城算
        const targetGarrison = garrisonTotal(target);
        const troops = Math.round(Math.max(18000, Math.min(40000, Math.round(targetGarrison * 1.2) + 5000)) * difficultyParams(config.difficulty).aiTroopMult);
        const aiGens = pickBestAiGenerals(generals, af, difficultyParams(config.difficulty).aiGeneralsPerAttack);
        if (difficultyParams(config.difficulty).aiUsesSupplyCut && target.owner === playerFaction) { setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], food: Math.max(0, prev[playerFaction].food - 200) } })); pushLog(`【困難AI斷糧】${FACTION_META[af].name} 軍劫斷我方糧道，我方糧 -200！`); }
        const unitId = pickAiUnitId(from);
        pushLog(
          `【敵軍來襲】${FACTION_META[af].name} 軍進攻${target.owner === playerFaction ? '我方' : ''} ${target.name}！（${aiGens.map((g) => g.name).join('、')}，${formatTroopsWithUnit(troops)}，${decision.reason}）`
        );
        playSound('battle');
        const hardDecision = hardAiBattleDecision({ difficulty: config.difficulty ?? 'normal', aiAttackPower: troops / 100, playerDefensePower: targetGarrison / 100, aiGeneralCount: aiGens.length, combinedReady: true, playerFormation: 'yulin', aiFormation: 'yulin', hasStratagem: aiGens.some((g) => g.equippedStratagems.length > 0) });
        if (config.difficulty === 'hard') pushLog(`【困難AI】${hardDecision.reason}`);
        triggerBattle(target, af, aiGens.map((g) => g.id), unitId, troops, hardDecision.action === 'counter_formation' ? 'heyi' : 'yulin', target.owner !== playerFaction, true, from.id, quickEncirclementSides(workingNodes, target.id, af, from.id));
        if (target.owner === playerFaction) break; // 玩家被打就開戰了，本回合其他 AI 先等等
      }
    }

    // 5. Check Quick Mode Victory Conditions
    const playerCities = nodes.filter((n) => n.owner === playerFaction);
    const scenarioDef = config.scenarioId ? SCENARIOS.find((s) => s.id === config.scenarioId) : undefined;
    if (scenarioDef && (config.scenarioTargetCityIds ?? scenarioDef.targetCityIds).length > 0 && (config.scenarioTargetCityIds ?? scenarioDef.targetCityIds).every((id) => nodes.find((n) => n.id === id)?.owner === playerFaction)) {
      setWinnerBanner(`勝利！【${scenarioDef.name}】劇本目標達成：${scenarioDef.objective}`);
    } else if (scenarioDef && nextTurn > scenarioDef.turnLimit) {
      setWinnerBanner(`敗北：【${scenarioDef.name}】超過 ${scenarioDef.turnLimit} 回合仍未達成劇本目標。`);
    } else if (playerCities.length === 0) {
      setWinnerBanner('敗北：我方已失去所有城池。');
    } else if (
      config.quickVictory === 'unify' &&
      nodes.every((n) => n.owner === playerFaction || n.owner === 'neutral')
    ) {
      setWinnerBanner(`大獲全勝！${FACTION_META[playerFaction].name} 統一中原！`);
    } else if (
      config.quickVictory === 'capture_capital_12' &&
      nextTurn <= 12 &&
      playerCities.some((c) => c.isCapitalTarget)
    ) {
      setWinnerBanner(`勝利！於第 ${nextTurn} 回合成功奪下皇城！`);
    } else if (
      config.quickVictory === 'hold_8_turns' &&
      nextTurn >= 8 &&
      playerCities.some((c) => c.tier === 'capital')
    ) {
      setWinnerBanner(`勝利！成功堅守主城滿 8 回合！`);
    } else if (config.quickVictory === 'kill_30000' && playerEcon.kills >= 300000) {
      setWinnerBanner(`勝利！累計殲滅敵軍突破 30萬兵！`);
    }
  };

  // Economy / Generals / Shop callbacks
  const handleRecruitTroops = (unitId: string, amount: number) => {
    const uDef = UNIT_MAP[unitId];
    if (!uDef) return;
    // 第七輪缺口A：招募限定玩家城，選到別人的城直接擋下並提示（不扣金、不扣政令）
    const block = recruitBlockReason(selectedNode, playerFaction);
    if (block) { pushLog(`【招募】${block}`); playSound('error'); return; }
    amount = amount + buildingEffects(selectedNode?.buildings).recruitBonusTroops;
    const cost = Math.round((amount / 1000) * uDef.costGold);
    if (playerEcon.gold < cost) return;
    if (!consumeAp(1)) return;
    setEconomies((prev) => ({
      ...prev,
      [playerFaction]: {
        ...prev[playerFaction],
        gold: prev[playerFaction].gold - cost,
        troopPool: {
          ...prev[playerFaction].troopPool,
          [unitId]: (prev[playerFaction].troopPool[unitId] || 0) + amount,
        },
      },
    }));
    // 徵兵同時進駐當前城池守軍：只加總池不加城池時，城防永遠不因徵兵變強，
    // 玩家看著城池數字不動會以為徵兵沒用；兩邊同加才一致
    if (selectedNode && selectedNode.owner === playerFaction) {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === selectedNode.id
            ? {
                ...n,
                garrisonTroops: {
                  ...n.garrisonTroops,
                  [unitId]: (n.garrisonTroops[unitId] || 0) + amount,
                },
              }
            : n
        )
      );
      pushLog(`【徵兵】在${selectedNode.name}招募 ${formatTroopsWithUnit(amount)}${uDef.name}，進駐${selectedNode.name}守軍與總兵力池（花費 ${cost} 金）。`);
    } else {
      pushLog(`【徵兵】招募 ${formatTroopsWithUnit(amount)}${uDef.name} 進入總兵力池（花費 ${cost} 金）。`);
    }
  };

  const handleTrainUpgrade = (fromId: string, toId: string, amount: number) => {
    const fromDef = UNIT_MAP[fromId];
    const toDef = UNIT_MAP[toId];
    if (!fromDef || !toDef) return;
    const diff = Math.round(((toDef.costGold - fromDef.costGold) * amount) / 1000);
    if ((playerEcon.troopPool[fromId] || 0) < amount || playerEcon.gold < diff) return;
    if (!consumeAp(1)) return;
    setEconomies((prev) => ({
      ...prev,
      [playerFaction]: {
        ...prev[playerFaction],
        gold: prev[playerFaction].gold - diff,
        troopPool: {
          ...prev[playerFaction].troopPool,
          [fromId]: (prev[playerFaction].troopPool[fromId] || 0) - amount,
          [toId]: (prev[playerFaction].troopPool[toId] || 0) + amount,
        },
      },
    }));
    pushLog(`【兵種訓練】${formatTroopsWithUnit(amount)}${fromDef.name} 升級為 ${toDef.name}！`);
  };

  const handleBuyGeneral = (slotIdx: number) => {
    const slot = shopSlots[slotIdx];
    if (!slot || slot.sold) return;
    const price = activeEvent?.id === 'shop_sale' ? Math.round(slot.price * 0.5) : slot.price;
    if (playerEcon.gold < price) return;
    setEconomies((p) => ({
      ...p,
      [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold - price },
    }));
    setShopSlots((prev) => prev.map((s, i) => (i === slotIdx ? { ...s, sold: true } : s)));
    setGenerals((prev) =>
      prev.map((g) => (g.id === slot.generalId ? { ...g, owned: true, faction: playerFaction } : g))
    );
    const gName = generals.find((g) => g.id === slot.generalId)?.name || '';
    pushLog(`【聚賢閣】花費 ${price} 金招募 ${gName} 入陣！`);
  };

  const handleGachaPull = () => {
    const cost = activeEvent?.id === 'shop_sale' ? 150 : 300;
    if (playerEcon.gold < cost) return;
    const nextPity = gachaPity + 1;
    const isPity = nextPity >= 10;
    // 抽卡只抽「尚未被任何勢力持有」的武將：敵方武將是被 AI 持有的，
    // 只能靠俘虜招降取得，不能用點將台抽走（舊寫法只排除玩家已持有，池裡混著曹操等敵將）
    const pool = generals.filter((g) => {
      if (g.owned) return false;
      if (isPity) {
        return Math.max(g.stats.wu, g.stats.tong, g.stats.zhi, g.stats.zheng, g.stats.mei) >= 90;
      }
      return true;
    });
    if (pool.length === 0) {
      pushLog('【點將台】已無可抽的武將，本次未扣金。');
      return;
    }
    const picked = pool[Math.floor(Math.random() * pool.length)];
    setGachaPity(isPity ? 0 : nextPity);
    setEconomies((p) => ({
      ...p,
      [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold - cost },
    }));
    setGenerals((prev) =>
      prev.map((g) =>
        g.id === picked.id
          ? {
              ...g,
              owned: true,
              faction: playerFaction,
              exp: g.owned ? g.exp + 150 : g.exp,
            }
          : g
      )
    );
    pushLog(
      `【點將台】${isPity ? '★保底（第 10 抽）頂級名將！' : ''}抽中 ${picked.name}（武${picked.stats.wu} 統${picked.stats.tong} 智${picked.stats.zhi}）！`
    );
  };


  // ===== 第七輪 handlers =====
  // reputation / achievements / 成就 useEffect 已移到提前 return 之前（見上方），
  // 這裡不可再放任何 hook，否則開局又會 hooks 順序改變而白屏。
  const handleBuild = (buildingId: string) => {
    if (!selectedNode) return;
    const id = buildingId as keyof typeof selectedNode.buildings & string;
    const check = canBuildBuilding(selectedNode, playerEcon, id as never, playerFaction);
    if (!check.ok) { pushLog(`【建設】${check.reason}`); playSound('error'); return; }
    const level = selectedNode.buildings?.[id as never] ?? 0;
    const cost = buildingCost(id as never, level);
    if (!consumeAp(1)) return;
    setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: prev[playerFaction].gold - cost.gold, food: prev[playerFaction].food - cost.food } }));
    setNodes((prev) => prev.map((n) => {
      if (n.id !== selectedNode.id) return n;
      const buildings = { ...(n.buildings || {}), [id]: level + 1 };
      const eff = buildingEffects(buildings);
      const prevEff = buildingEffects(n.buildings);
      return { ...n, buildings, maxWallHp: n.maxWallHp + (eff.wallHpBonus - prevEff.wallHpBonus), wallHp: n.wallHp + (eff.wallHpBonus - prevEff.wallHpBonus), maxGateHp: n.maxGateHp + (eff.gateHpBonus - prevEff.gateHpBonus), gateHp: n.gateHp + (eff.gateHpBonus - prevEff.gateHpBonus) };
    }));
    pushLog(`【建設】${selectedNode.name} ${BUILDINGS.find((b) => b.id === id)?.name} 升到 ${level + 1} 級（花 ${cost.gold} 金、${cost.food} 糧）。`);
    playSound('coin');
  };

  const otherFactions = () => (Object.keys(FACTION_META) as FactionId[]).filter((f) => f !== 'neutral' && f !== playerFaction && nodes.some((n) => n.owner === f));
  // 第八輪外交：先選勢力、顯示成本、確認後才執行（舊版自動向第一個勢力付錢、聯姻免費）。
  const handleTribute = (target: FactionId) => {
    if (!target || target === playerFaction || target === 'neutral') return;
    const cost = tributeCost(reputation);
    if (playerEcon.gold < cost) { pushLog(`【進貢】金幣不足，需要 ${cost} 金，目前 ${playerEcon.gold} 金。`); playSound('error'); return; }
    if (!consumeAp(1)) return;
    setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: prev[playerFaction].gold - cost, reputation: Math.min(100, reputation + 5) } }));
    setRelations((prev) => [...prev.filter((r) => !((r.factionA === playerFaction && r.factionB === target) || (r.factionB === playerFaction && r.factionA === target))), { factionA: playerFaction, factionB: target, status: 'truce' as const, untilTurn: turn + 3, untilMs: Date.now() + 180000 }]);
    pushLog(`【進貢】向 ${FACTION_META[target].name} 進貢 ${cost} 金，名聲 +5，停戰 3 回合。`);
  };
  const handleMarriage = (target: FactionId) => {
    if (!target || target === playerFaction || target === 'neutral') return;
    const eff = marriageAllianceEffect();
    if (playerEcon.gold < eff.goldCost) { pushLog(`【聯姻】聘禮不足，需要 ${eff.goldCost} 金，目前 ${playerEcon.gold} 金。`); playSound('error'); return; }
    if (!consumeAp(1)) return;
    setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: prev[playerFaction].gold - eff.goldCost, reputation: Math.min(100, reputation + eff.reputation) } }));
    setGenerals((prev) => prev.map((g) => g.owned && g.faction === playerFaction ? { ...g, loyalty: Math.min(100, g.loyalty + eff.loyalty) } : g));
    setRelations((prev) => [...prev.filter((r) => !((r.factionA === playerFaction && r.factionB === target) || (r.factionB === playerFaction && r.factionA === target))), { factionA: playerFaction, factionB: target, status: 'ally' as const, untilTurn: turn + eff.truceTurns, untilMs: Date.now() + 600000 }]);
    pushLog(`【聯姻】與 ${FACTION_META[target].name} 聯姻結盟 ${eff.truceTurns} 回合（聘禮 ${eff.goldCost} 金），名聲 +${eff.reputation}，全軍忠誠 +${eff.loyalty}。`);
  };
  const handleBetray = () => {
    // 第九輪：背叛只對真盟友（ally），停戰（truce）不算盟約、不能背叛
    const rel = relations.find(
      (r) =>
        r.status === 'ally' &&
        (r.factionA === playerFaction || r.factionB === playerFaction) &&
        (config?.mode === 'battle_royale' ? (r.untilMs ?? 0) > Date.now() : r.untilTurn >= turn)
    );
    if (!rel) { pushLog('【背叛】目前沒有真盟友（停戰不算盟約），不能背叛。'); playSound('error'); return; }
    if (!consumeAp(1)) return;
    const target = rel.factionA === playerFaction ? rel.factionB : rel.factionA;
    setRelations((prev) =>
      prev.filter(
        (r) =>
          !(
            ((r.factionA === playerFaction && r.factionB === target) ||
              (r.factionB === playerFaction && r.factionA === target)) &&
            r.status === 'ally'
          )
      )
    );
    setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], reputation: reputationAfterBetrayal(reputation) } }));
    setGenerals((prev) => prev.map((g) => g.owned && g.faction === playerFaction ? { ...g, loyalty: Math.max(0, g.loyalty - 5) } : g));
    pushLog(`【背叛】撕毀與 ${FACTION_META[target].name} 的同盟！名聲 -30（現 ${reputationAfterBetrayal(reputation)}），全軍忠誠 -5，雙方恢復敵對。`);
    playSound('error');
  };
  const handleRequestAllyHelp = () => {
    const rel = relations.find((r) => r.status === 'ally' && (r.factionA === playerFaction || r.factionB === playerFaction));
    if (!rel) { pushLog('【盟友救援】目前沒有同盟，先締結同盟或聯姻。'); return; }
    if (!consumeAp(1)) return;
    const ally = rel.factionA === playerFaction ? rel.factionB : rel.factionA;
    const decision = allyHelpDecision({ allyFaction: ally, attackerFaction: otherFactions().find((f) => f !== ally) || 'neutral', reputation });
    if (decision.helps) {
      const weakest = nodes.filter((n) => n.owner === playerFaction).sort((a, b) => Object.values(a.garrisonTroops).reduce((x, y) => x + y, 0) - Object.values(b.garrisonTroops).reduce((x, y) => x + y, 0))[0];
      if (weakest) setNodes((prev) => prev.map((n) => n.id === weakest.id ? { ...n, garrisonTroops: { ...n.garrisonTroops, t1_militia: (n.garrisonTroops.t1_militia || 0) + 10000 } } : n));
      pushLog(`【盟友救援】${FACTION_META[ally].name} 派兵 1萬 增援 ${weakest?.name ?? '我方城池'}！${decision.reason}`);
    } else {
      pushLog(`【盟友救援】${FACTION_META[ally].name} 沒有派兵。${decision.reason}`);
    }
  };

  // ===== 第十九輪：外交擴充／內政擴充／俘虜擴充 =====
  const handleRound19Diplomacy = (action: DiplomacyAction, target: FactionId) => {
    if (!target || target === playerFaction || target === 'neutral') return;
    if (action === 'marriage' && playerEcon.gold < 300) { pushLog('【聯姻】聘禮不足，需要 300 金。'); playSound('error'); return; }
    if (!consumeAp(1)) return;
    const rel = relations.find((r) => (r.factionA === playerFaction && r.factionB === target) || (r.factionB === playerFaction && r.factionA === target));
    const myCities = Math.max(1, nodes.filter((n) => n.owner === playerFaction).length);
    const theirCities = Math.max(1, nodes.filter((n) => n.owner === target).length);
    const decision = evaluateDiplomacy({
      action, currentStatus: rel?.status ?? 'none', reputation,
      powerRatio: myCities / theirCities,
    });
    const label = { ally: '結盟', truce: '停戰', borrow_path: '借道', marriage: '聯姻', threaten: '威脅' }[action];
    pushLog(`【外交・${label}】向 ${FACTION_META[target].name}：${decision.reason}`);
    if (decision.goldCost > 0 && decision.accepted) {
      setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: prev[playerFaction].gold - decision.goldCost } }));
    }
    if (decision.reputationDelta !== 0) {
      setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], reputation: Math.max(0, Math.min(100, (prev[playerFaction].reputation ?? 70) + decision.reputationDelta)) } }));
    }
    if (decision.borrowPath && decision.accepted) {
      setBorrowPath({ faction: target, untilTurn: turn + decision.turns });
    }
    if (decision.relationStatus && decision.relationStatus !== 'war') {
      setRelations((prev) => [...prev.filter((r) => !((r.factionA === playerFaction && r.factionB === target) || (r.factionB === playerFaction && r.factionA === target))),
        { factionA: playerFaction, factionB: target, status: decision.relationStatus as 'ally' | 'truce', untilTurn: turn + decision.turns, untilMs: Date.now() + decision.turns * 60000 }]);
    }
    if (action === 'marriage' && decision.accepted) {
      setGenerals((prev) => prev.map((g) => g.owned && g.faction === playerFaction ? { ...g, loyalty: Math.min(100, g.loyalty + 5) } : g));
    }
    playSound(decision.accepted ? 'coin' : 'error');
  };

  const handleRound19Internal = (kind: InternalAction) => {
    if (!selectedNode || selectedNode.owner !== playerFaction) { pushLog('【內政】先選一座我方城池再施政。'); return; }
    const topZheng = Math.max(50, ...ownedPlayerGenerals.map((g) => g.stats.zheng));
    const result = internalAction(kind, topZheng);
    if (result.goldDelta < 0 && playerEcon.gold < -result.goldDelta) { pushLog(`【內政】金幣不足，需要 ${-result.goldDelta} 金。`); playSound('error'); return; }
    if (!consumeAp(1)) return;
    setEconomies((prev) => ({ ...prev, [playerFaction]: {
      ...prev[playerFaction],
      gold: prev[playerFaction].gold + result.goldDelta,
      food: prev[playerFaction].food + result.foodDelta,
    } }));
    if (result.gateHeal > 0 || result.wallHeal > 0) {
      setNodes((prev) => prev.map((n) => n.id === selectedNode.id ? {
        ...n,
        gateHp: Math.min(n.maxGateHp, n.gateHp + result.gateHeal),
        wallHp: Math.min(n.maxWallHp, n.wallHp + result.wallHeal),
      } : n));
    }
    if (result.loyaltyDelta !== 0) {
      setGenerals((prev) => prev.map((g) => g.owned && g.faction === playerFaction
        ? { ...g, loyalty: Math.max(0, Math.min(100, g.loyalty + result.loyaltyDelta)) } : g));
    }
    pushLog(`【內政】${selectedNode.name}：${result.desc}`);
    playSound('coin');
  };

  const handleRound19Prisoner = (generalId: string, action: PrisonerAction) => {
    const prisoner = generals.find((g) => g.id === generalId && g.capturedBy === playerFaction);
    if (!prisoner) { pushLog('【俘虜】找不到這名俘虜。'); return; }
    const mei = Math.max(50, ...ownedPlayerGenerals.map((g) => g.stats.mei));
    const result = prisonerActionResult(action, { loyalty: prisoner.loyalty, mei });
    pushLog(`【俘虜・${prisoner.name}】${result.desc}`);
    if (result.goldDelta !== 0) {
      setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: prev[playerFaction].gold + result.goldDelta } }));
    }
    if (result.reputationDelta !== 0) {
      setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], reputation: Math.max(0, Math.min(100, (prev[playerFaction].reputation ?? 70) + result.reputationDelta)) } }));
    }
    setGenerals((prev) => prev.map((g) => {
      if (g.id !== generalId) return g;
      if (action === 'recruit' && result.success) return { ...g, capturedBy: null, owned: true, faction: playerFaction, loyalty: 80 };
      if (action === 'release' || action === 'ransom') return { ...g, capturedBy: null };
      return { ...g, loyalty: Math.max(0, Math.min(100, g.loyalty + result.loyaltyDelta)) };
    }));
    playSound(result.success ? 'coin' : 'error');
  };

  // 第十九輪戰後紀錄：養成經驗／每日任務／戰績／賽季／軍團／回放（本地）
  const recordRound19Battle = (finalBattle: BattleState, playerWon: boolean | null, score = 0) => {
    try {
      let profile = loadProfile();
      const playerSide = finalBattle.attackerFaction === playerFaction ? 'attacker'
        : finalBattle.defenderFaction === playerFaction ? 'defender'
        : finalBattle.quickPlay?.playerSide ?? 'attacker';
      const myUnits = finalBattle.units.filter((u) => u.side === playerSide && !u.generalId.startsWith('militia_'));
      for (const u of myUnits) profile = addGrowthExp(profile, u.generalId, playerWon ? 60 : 25);
      const maxDamage = Math.max(finalBattle.summary?.attackerLosses || 0, finalBattle.summary?.defenderLosses || 0);
      profile = recordBattleRecords(profile, { won: playerWon, generalIds: myUnits.map((u) => u.generalId), maxDamage });
      if (finalBattle.quickPlay) profile = recordSeasonResult(profile, playerWon === true, score);
      profile = {
        ...profile,
        replays: [{
          id: `rpl_${Date.now()}`, title: `${finalBattle.targetNodeName}之戰`,
          at: Date.now(), winner: playerWon === null ? '平手' : playerWon ? '勝利' : '敗北',
          nodeName: finalBattle.targetNodeName, logLines: finalBattle.logs.slice(-30),
          steps: finalBattle.replaySteps,
        }, ...profile.replays].slice(0, 20),
      };
      saveProfile(profile);
      if (profile.vibration) vibrateDevice(playerWon ? [60, 40, 90] : 80);
    } catch { /* 紀錄失敗不影響遊戲 */ }
  };

  const handleCloudUpload = async () => {
    const data = buildSaveData({ config, nodes, generals, economies, turn, weather, marches, shopSlots, gachaPity, logs, relations, battle, selectedNodeId });
    const res = await uploadSaveToCloud('slot1', data);
    pushLog(`【雲端存檔】${res.reason}`);
    if (!res.ok) playSound('error');
  };
  const handleCloudDownload = async () => {
    const res = await downloadSaveFromCloud('slot1');
    if (res.ok && res.data) {
      saveGame('slot1', res.data as never);
      doLoadSave('slot1');
    } else {
      pushLog(`【雲端存檔】${res.reason}`);
      playSound('error');
    }
  };

  const totalPoolTroops = Object.values(playerEcon.troopPool).reduce((s, v) => s + v, 0);
  const ownedCityGarrisonTroops = nodes.filter((n) => n.owner === playerFaction).reduce((sum, n) => sum + Object.values(n.garrisonTroops).reduce((a, c) => a + Math.max(0, c), 0), 0);
  const unstationedPoolTroops = totalPoolTroops - ownedCityGarrisonTroops;
  const ownedCityCount = nodes.filter((n) => n.owner === playerFaction).length;

  return (
    <div className="app-shell">
      {/* Top HUD */}
      <header className="top-hud">
        <div className="hud-left">
          <strong className="brand">三國戰棋</strong>
          <span className={`badge f-${playerFaction}`}>{FACTION_META[playerFaction].name}軍</span>
          <span className="badge">房間 {config.roomCode}{wsConnected ? ' 🟢連線' : ''}</span>
          {config.mode === 'battle_royale' && (
            <span className="badge">
              {wsConnected
                ? `在線真人 ${Math.max(1, onlinePlayers.length)}／上限 ${config.maxPlayers ?? 6} 人`
                : `本機 AI 房間：真人 1 人・AI 勢力 ${Object.keys(economies).filter((f) => f !== playerFaction && f !== 'neutral').length}・上限 ${config.maxPlayers ?? 6} 人`}
            </span>
          )}
          {config.mode === 'quick' ? (
            <>
              <span className="badge">第 {turn} 回合</span>
              <span className="badge highlight">政令點 {playerEcon.actionPoints}/{playerEcon.maxActionPoints}</span>
            </>
          ) : (
            <>
              <span className="badge highlight">大亂鬥即時模式</span>
              <span className="badge highlight">政令點 {playerEcon.actionPoints}/{playerEcon.maxActionPoints}</span>
              {newbieProtRemainingSec > 0 && (
                <span className="badge warn">免戰保護 {newbieProtRemainingSec}s</span>
              )}
              {capitalHoldSec > 0 && (
                <span className="badge warn">守皇城 {capitalHoldSec}/300s</span>
              )}
            </>
          )}
          <span className="badge">{SEASON_NAMES[seasonForTurn(turn)]}季・天氣：{WEATHER_INFO[weather].name}（{seasonEffects(seasonForTurn(turn), weather).desc}）</span>
          {holdsEmperor && (
            <span className="badge highlight">👑 挾天子・收入×{EMPEROR_HOLDER_BONUS.taxMult}</span>
          )}
          {activeEvent && <span className="badge warn">詞條：{activeEvent.name}</span>}
        </div>

        <div className="hud-right">
          <span>💰 {playerEcon.gold} 金</span>
          <span>🌾 {playerEcon.food} 糧</span>
          <span title={`各城守軍合計 ${formatTroops(ownedCityGarrisonTroops)}；總兵池還含未駐城／行軍預備兵 ${formatTroops(unstationedPoolTroops)}，所以和各城加總可能差一點`}>⚔️ 總兵池 {formatTroops(totalPoolTroops)}（城內 {formatTroops(ownedCityGarrisonTroops)}＋未駐城 {formatTroops(unstationedPoolTroops)}）</span>
          <span>🏯 城池 {ownedCityCount}</span>
          <span>💀 殲敵 {formatTroops(playerEcon.kills)}</span><span>🔬 TP {playerEcon.tp || 0}</span>{config.twoPlayerLocal && <span className="badge highlight">雙人同機 1P攻/2P守</span>}
          {config.mode === 'quick' && (
            <button className="btn-primary btn-sm" onClick={handleEndQuickTurn}>
              結束回合 ▶
            </button>
          )}
          <button className="btn-gold-outline btn-sm" onClick={() => setShowQuestModal(true)}>
            📋 任務清單
          </button>
          <button className="btn-gold-outline btn-sm" onClick={() => setShowRound19(true)}>
            🌟 養成抽卡中心
          </button>
          {/* 第四輪：教學／存檔／讀檔／戰績／音效開關 */}
          <button className="btn-secondary btn-sm" onClick={() => { playSound('click'); setShowTutorial(true); }}>
            📖 教學
          </button>
          <button className="btn-secondary btn-sm" onClick={() => { playSound('click'); setShowHowTo(true); }}>
            ❓ 怎麼玩
          </button>
          <button className="btn-secondary btn-sm" onClick={() => openSaveLoad('save')}>
            💾 存檔
          </button>
          <button className="btn-secondary btn-sm" onClick={() => openSaveLoad('load')}>
            📂 讀檔
          </button>
          <button className="btn-secondary btn-sm" onClick={() => { setCareerStats(loadStats()); setBattleReports(listBattleReports()); setShowStats(true); }}>
            🏆 戰績
          </button>
          <button
            className="btn-mini"
            title={soundOn ? '點一下關音效' : '點一下開音效'}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              setSoundEnabled(next);
              if (next) playSound('click');
            }}
          >
            {soundOn ? '🔊 音效開' : '🔇 音效關'}
          </button>
          <button className="btn-secondary btn-sm" disabled={battleReports.length === 0} onClick={() => setReplaySteps(((battleReports[0]?.replaySteps as ReplayStep[]) || []))}>
            ▶ 回放上一仗
          </button>
          <button className="btn-mini" onClick={() => setConfig(null)}>
            返回大廳
          </button>
        </div>
      </header>

      {/* 10s Incoming Attack Alert Banner (Battle Royale) */}
      {incomingAlert && (
        <div className="alert-banner">
          <div>
            ⚠️ <strong>緊急軍情！</strong>
            {FACTION_META[incomingAlert.attackerFaction].name} 軍（{formatTroopsWithUnit(incomingAlert.attackerTroops)}）
            正在進攻我方 <strong>{incomingAlert.nodeName}</strong>！剩餘{' '}
            <strong>{Math.max(0, Math.ceil((incomingAlert.expiresAtMs - nowMs) / 1000))} 秒</strong>
            後將交由自動防禦 AI 接管。
          </div>
          <button
            className="btn-danger"
            onClick={() => {
              const tNode = nodes.find((n) => n.id === incomingAlert.nodeId);
              if (tNode) {
                triggerBattle(
                  tNode,
                  incomingAlert.attackerFaction,
                  incomingAlert.attackerGeneralIds,
                  incomingAlert.attackerUnitId,
                  incomingAlert.attackerTroops,
                  'yulin',
                  false,
                  true,
                  incomingAlert.fromNodeId,
                  undefined,
                  0,
                  incomingAlert.attackerAssignments
                );
              }
              setIncomingAlert(null);
            }}
          >
            立即手動接管防禦！
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="workspace">
        <div className="map-pane">
          <StrategicMap
            nodes={nodes}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            marches={marches}
            nowMs={nowMs}
            playerFaction={playerFaction}
            bountyFaction={bountyFaction}
            generals={generals}
            focusNode={mapFocus}
            turn={turn}
            mode={config.mode}
          />
          <div className="bottom-log-bar">
            {logs.slice(0, 4).map((l, idx) => (
              <div key={idx} className="log-line">
                {l}
              </div>
            ))}
          </div>
        </div>

        {/* Right Control Drawer */}
        <aside className="side-pane">
          <div className="side-tabs">
            <button className={activeTab === 'city' ? 'active' : ''} onClick={() => setActiveTab('city')}>
              據點／出征
            </button>
            <button className={activeTab === 'generals' ? 'active' : ''} onClick={() => setActiveTab('generals')}>
              武將 ({ownedPlayerGenerals.length})
            </button>
            <button className={activeTab === 'recruit' ? 'active' : ''} onClick={() => setActiveTab('recruit')}>
              兵營／商店
            </button>
            <button className={activeTab === 'diplomacy' ? 'active' : ''} onClick={() => setActiveTab('diplomacy')}>
              外交／謀略
            </button>
            <button className={activeTab === 'round7' ? 'active' : ''} onClick={() => setActiveTab('round7')}>
              建設／成就
            </button>
          </div>

          <div className="side-content">
            {activeTab === 'city' && selectedNode && (
              <div className="panel-stack">
                <div className="sub-box">
                  <div className="row-between">
                    <h3>
                      {selectedNode.name}（
                      {selectedNode.type === 'pass'
                        ? '關隘'
                        : selectedNode.type === 'ferry'
                        ? '渡口'
                        : selectedNode.tier === 'famous'
                        ? '名城'
                        : selectedNode.tier === 'capital'
                        ? '大城'
                        : selectedNode.tier === 'medium'
                        ? '中城'
                        : '小城'}
                      ）
                    </h3>
                    <span className={`badge f-${selectedNode.owner}`}>
                      {FACTION_META[selectedNode.owner].name}
                    </span>
                  </div>
                  <div className="stat-pills">
                    <span>稅收 {selectedNode.taxGold}金/{selectedNode.taxFood}糧</span>
                    <span>城門 {selectedNode.gateHp}/{selectedNode.maxGateHp}</span>
                    <span>城牆 {selectedNode.wallHp}/{selectedNode.maxWallHp}</span>
                  </div>

                  {selectedNode.owner === playerFaction ? (
                    <>
                      <div className="btn-wrap" style={{ marginTop: 8 }}>
                        <button className="btn-secondary btn-sm" onClick={() => handleDomestic('tax')}>
                          徵稅
                        </button>
                        <button className="btn-secondary btn-sm" onClick={() => handleDomestic('food')}>
                          屯糧
                        </button>
                        <button className="btn-secondary btn-sm" onClick={() => handleDomestic('repair')}>
                          修城
                        </button>
                        <button className="btn-secondary btn-sm" onClick={() => handleDomestic('rest')}>
                          休整(+35體)
                        </button>
                        <button className="btn-secondary btn-sm" onClick={() => handleDomestic('feast')}>
                          犒賞(-100糧)
                        </button>
                        <button
                          className="btn-warning btn-sm"
                          onClick={() => setEditingPresetNodeId(selectedNode.id)}
                        >
                          🛡 設定自動防禦預案 ({selectedNode.defensePreset.generalIds.length}將)
                        </button>
                      </div>

                      {/* March Launcher */}
                      <div className="sub-box" style={{ marginTop: 10 }}>
                        <div className="section-label">出征／進攻相鄰據點</div>
                        <div className="form-compact">
                          <div>
                            <div className="section-label">
                              調兵武將（進攻敵城請按下方「我要進攻」，逐將選兵種兵力）
                            </div>
                            <div className="btn-wrap">
                              {ownedPlayerGenerals.map((g) => {
                                const blocked =
                                  g.transfer != null || (g.cityId != null && g.cityId !== selectedNode.id);
                                // 第八輪：行軍中／不在此城自動不勾（不再停用已勾選鎖死整隊）
                                const checked = marchGenIds.includes(g.id) && !blocked;
                                return (
                                  <label
                                    key={g.id}
                                    className="check-item"
                                    title={
                                      blocked
                                        ? g.transfer
                                          ? `${g.name} 正在行軍調動中，不能同時出征`
                                          : `${g.name} 現在在${nodes.find((n) => n.id === g.cityId)?.name || '別處'}，不在${selectedNode.name}`
                                        : `${g.name}（Lv.${g.level} 體${g.stamina}，統兵上限 ${formatTroops(getCommandCap(g))}）`
                                    }
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={blocked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setMarchGenIds((prev) =>
                                            prev.length >= 5 ? prev : [...prev, g.id]
                                          );
                                        } else {
                                          setMarchGenIds((prev) => prev.filter((id) => id !== g.id));
                                        }
                                      }}
                                    />
                                    {g.name}（Lv.{g.level} 體{g.stamina}）
                                    {blocked ? (g.transfer ? '（行軍中，不能出征）' : '（不在此城）') : ''}
                                  </label>
                                );
                              })}
                            </div>
                            {marchGenIds.length >= 5 && (
                              <div className="hint-text">已選滿 5 位武將。</div>
                            )}
                          </div>
                          <label>
                            出戰兵種（以出發城內守軍為準）
                            <select
                              value={(selectedNode.garrisonTroops[marchUnitId] || 0) > 0 ? marchUnitId : Object.entries(selectedNode.garrisonTroops).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''}
                              onChange={(e) => setMarchUnitId(e.target.value)}
                            >
                              {Object.entries(selectedNode.garrisonTroops)
                                .filter(([, cnt]) => cnt > 0)
                                .map(([uid, cnt]) => (
                                  <option key={uid} value={uid}>
                                    {UNIT_MAP[uid]?.name}（城內 {formatTroops(cnt)}／總池 {formatTroops(playerEcon.troopPool[uid] || 0)}）
                                  </option>
                                ))}
                              {Object.values(selectedNode.garrisonTroops).every((c) => c <= 0) && (
                                <option value="">城內無兵可派（先徵兵或調兵入城）</option>
                              )}
                            </select>
                          </label>
                          <label>
                            出兵數量
                            <input
                              type="number"
                              min={5000}
                              max={200000}
                              step={5000}
                              value={marchTroops}
                              onChange={(e) => setMarchTroops(Number(e.target.value))}
                            />
                          </label>
                          {(() => {
                            const effUid = (selectedNode.garrisonTroops[marchUnitId] || 0) > 0 ? marchUnitId : Object.entries(selectedNode.garrisonTroops).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
                            if (!effUid) return <div className="hint-text">城內無兵可派（先徵兵或調兵入城）。</div>;
                            const gensSel = ownedPlayerGenerals.filter((g) => marchGenIds.includes(g.id) && !g.transfer && g.cityId === selectedNode.id);
                            const cap = gensSel.reduce((sum, g) => sum + getCommandCap(g), 0);
                            const actual = Math.min(marchTroops, selectedNode.garrisonTroops[effUid] || 0, playerEcon.troopPool[effUid] || 0, cap || marchTroops);
                            const limit = actual >= marchTroops ? '' : actual === (selectedNode.garrisonTroops[effUid] || 0) ? '（受城內守軍限制）' : actual === (playerEcon.troopPool[effUid] || 0) ? '（受總兵池限制）' : '（受統兵上限限制）';
                            return (
                              <div className="hint-text">
                                出征預覽：{UNIT_MAP[effUid]?.name} 實際出兵 {formatTroopsWithUnit(actual)}{limit}
                                {gensSel.length > 1 ? `，${gensSel.length} 位武將平分（每隊約 ${formatTroopsWithUnit(Math.floor(actual / gensSel.length))}）` : ''}
                              </div>
                            );
                          })()}
                          <label>
                            行軍陣型
                            <select
                              value={marchFormation}
                              onChange={(e) => setMarchFormation(e.target.value as FormationId)}
                            >
                              <option value="yulin">魚鱗陣（步防+20%）</option>
                              <option value="fengshi">鋒矢陣（騎攻+25%）</option>
                              <option value="changshe">長蛇陣（行軍-30%時間）</option>
                              <option value="fangyuan">方圓陣（全防+30%）</option>
                              <option value="yanxing">雁行陣（弓程+1）</option>
                            </select>
                          </label>
                          <label className="check-item">
                            <input
                              type="checkbox"
                              checked={bypassPass}
                              onChange={(e) => setBypassPass(e.target.checked)}
                            />
                            暗度陳倉（額外耗 25 體無視關隘封鎖）
                          </label>
                          {chencangReady && (
                            <span className="badge highlight">暗度陳倉已備：下次出兵無視關隘</span>
                          )}
                        </div>

                        <div className="btn-wrap" style={{ marginTop: 8 }}>
                          {selectedNode.neighbors.map((nbId) => {
                            const nb = nodes.find((n) => n.id === nbId);
                            if (!nb) return null;
                            // 第六輪：圍攻預覽——快速遊戲看目標周邊友城數，大亂鬥看同勢力在途行軍數
                            const sides =
                              config.mode === 'battle_royale'
                                ? encirclementSidesFor(marches, nb.id, playerFaction, selectedNode.id)
                                : quickEncirclementSides(nodes, nb.id, playerFaction, selectedNode.id);
                            return (
                              <button
                                key={nb.id}
                                className={nb.owner === playerFaction ? 'btn-secondary btn-sm' : 'btn-danger btn-sm'}
                                onClick={() =>
                                  nb.owner === playerFaction
                                    ? handleLaunchMarch(nb)
                                    : setAttackSetup({ originId: selectedNode.id, targetId: nb.id })
                                }
                                title={
                                  nb.owner === playerFaction
                                    ? '調兵到友城'
                                    : sides >= 2
                                    ? `${sides} 面圍攻：攻方傷害 ×${Math.min(1.3, 1 + 0.1 * (sides - 1)).toFixed(1)}，守軍士氣 -${5 * (sides - 1)}${sides >= 3 ? '、無路可退' : ''}`
                                    : '單面進攻'
                                }
                              >
                                {nb.owner === playerFaction ? '調兵→' : '我要進攻'} {nb.name} (
                                {FACTION_META[nb.owner].name})
                                {nb.owner !== playerFaction ? (sides >= 2 ? `（圍攻 ${sides} 面・傷害×${Math.min(1.3, 1 + 0.1 * (sides - 1)).toFixed(1)}・守軍士氣-${5 * (sides - 1)}${sides >= 3 ? '・無路可退' : ''}）` : '（單面進攻）') : ''}
                              </button>
                            );
                          })}
                        </div>
                        {(() => {
                          const distant = reachableAttackTargets(nodes, selectedNode.id, playerFaction, borrowFactions).filter((t) => t.path.length > 2);
                          if (distant.length === 0) return null;
                          return (
                            <div className="btn-wrap" style={{ marginTop: 8 }}>
                              <span className="hint-text">從{selectedNode.name}經我方城池進攻（守軍 {formatTroopsWithUnit(Object.values(selectedNode.garrisonTroops).reduce((sum, c) => sum + Math.max(0, c), 0))}）：</span>
                              {distant.map(({ target, path }) => (
                                <button
                                  key={target.id}
                                  className="btn-danger btn-sm"
                                  onClick={() => setAttackSetup({ originId: selectedNode.id, targetId: target.id })}
                                  title={`路線 ${path.map((id) => nodes.find((n) => n.id === id)?.name ?? id).join('→')}，糧耗照 ${path.length - 1} 格算`}
                                >
                                  我要進攻 {target.name}（{FACTION_META[target.owner].name}・經{path.slice(1, -1).map((id) => nodes.find((n) => n.id === id)?.name ?? id).join('、')}）
                                </button>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    </>
                  ) : (
                    <div className="btn-wrap" style={{ marginTop: 8 }}>
                      <button className="btn-secondary btn-sm" onClick={() => handleDomestic('scout')}>
                        偵察敵城（耗 1 政令）
                      </button>
                      {reachableAttackOrigins(nodes, selectedNode.id, playerFaction, borrowFactions).map(({ origin, path, garrisonTotal }) => (
                        <button
                          key={origin.id}
                          className="btn-danger btn-sm"
                          onClick={() =>
                            setAttackSetup({ originId: origin.id, targetId: selectedNode.id })
                          }
                          title={path.length > 2 ? `路線 ${path.map((id) => nodes.find((n) => n.id === id)?.name ?? id).join('→')}，糧耗照 ${path.length - 1} 格算` : undefined}
                        >
                          我要進攻{selectedNode.name}（從{origin.name}出發・守軍{formatTroopsWithUnit(garrisonTotal)}{path.length > 2 ? `・經${path.slice(1, -1).map((id) => nodes.find((n) => n.id === id)?.name ?? id).join('、')}` : ''}）
                        </button>
                      ))}
                      {reachableAttackOrigins(nodes, selectedNode.id, playerFaction, borrowFactions).length === 0 && (
                        <span className="hint-text">
                          沒有經我方城池能到的路線，先打下中間的據點才能進攻{selectedNode.name}。
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'generals' && (
              <GeneralsPanel
                mode={config.mode}
                generals={ownedPlayerGenerals}
                prisoners={prisoners}
                capturedGenerals={generals.filter((g) => g.faction === playerFaction && g.capturedBy)}
                economy={playerEcon}
                shopSaleActive={activeEvent?.id === 'shop_sale'}
                nodes={nodes}
                turn={turn}
                nowMs={nowMs}
                onTransferGeneral={handleTransferGeneral}
                onFocusGeneral={(g) => {
                  if (g.cityId) {
                    setSelectedNodeId(g.cityId);
                    setMapFocus({ nodeId: g.cityId, nonce: Date.now() });
                    setActiveTab('city');
                    pushLog(`【定位】${g.name} 在${nodes.find((n) => n.id === g.cityId)?.name ?? '城池'}，地圖已捲過去。`);
                  }
                }}
                onUpgradeGeneralGold={(gid) => {
                  const g = generals.find((x) => x.id === gid);
                  if (!g || g.level >= 99) return;
                  // 花錢直衝：按武將身價收費（getShopPrice：良將 300／精銳 600／名將 1200）
                  const shopPrice = getShopPrice(g.priceTier);
                  const cost = activeEvent?.id === 'shop_sale' ? Math.round(shopPrice * 0.5) : shopPrice;
                  if (playerEcon.gold < cost) return;
                  setEconomies((p) => ({
                    ...p,
                    [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold - cost },
                  }));
                  setGenerals((prev) => prev.map((x) => (x.id === gid ? applyLevelUp(x) : x)));
                  pushLog(`【直衝升級】${g.name} 升至 Lv.${g.level + 1}！`);
                }}
                onBreakthroughRank={(gid) => {
                  const g = generals.find((x) => x.id === gid);
                  if (!g || g.rank >= 3) return;
                  const cost = (g.rank + 1) * 500;
                  if (playerEcon.gold < cost) return;
                  setEconomies((p) => ({
                    ...p,
                    [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold - cost },
                  }));
                  setGenerals((prev) =>
                    prev.map((x) => (x.id === gid ? { ...x, rank: (x.rank + 1) as 0 | 1 | 2 | 3 } : x))
                  );
                  pushLog(`【官職突破】${g.name} 晉升官職，解鎖名將強化與 T3 特種兵指揮權！`);
                }}
                onToggleStratagem={(gid, sid) => {
                  setGenerals((prev) =>
                    prev.map((g) => {
                      if (g.id !== gid) return g;
                      if (g.equippedStratagems.includes(sid)) {
                        return { ...g, equippedStratagems: g.equippedStratagems.filter((x) => x !== sid) };
                      }
                      const max = getMaxStratagemSlots(g.stats.zhi);
                      if (g.equippedStratagems.length >= max || !canLearnStratagem(g.id, g.stats.zhi, sid)) {
                        return g;
                      }
                      return { ...g, equippedStratagems: [...g.equippedStratagems, sid] };
                    })
                  );
                }}
                onEquipItem={(gid, eqId) => {
                  const item = EQUIPMENT_LIST.find((e) => e.id === eqId);
                  if (!item) return;
                  setGenerals((prev) =>
                    prev.map((g) =>
                      g.id === gid ? { ...g, equipment: { ...g.equipment, [item.slot]: eqId } } : g
                    )
                  );
                  setEconomies((p) => {
                    const inv = [...p[playerFaction].inventoryEquipment];
                    const idx = inv.indexOf(eqId);
                    if (idx >= 0) inv.splice(idx, 1);
                    return {
                      ...p,
                      [playerFaction]: { ...p[playerFaction], inventoryEquipment: inv },
                    };
                  });
                  pushLog(`【裝備】已為武將裝備 ${item.name}！`);
                }}
                onHandlePrisoner={(gid, action) => {
                  const pGen = generals.find((g) => g.id === gid);
                  if (!pGen) return;
                  // 'release' 是 PrisonerDisposition 的釋放動作（無償放回原勢力）；'ransom' 是現有面板的贖金釋放，兩者都只清 capturedBy（被俘期間 faction 未變，故即回原勢力）
                  if (action === 'release') {
                    const out = prisonerOutcome('release');
                    setGenerals((prev) => prev.map((g) => (g.id === gid ? { ...g, capturedBy: null } : g)));
                    setEconomies((p) => ({ ...p, [playerFaction]: { ...p[playerFaction], reputation: Math.min(100, (p[playerFaction].reputation ?? 70) + out.reputation) } }));
                    pushLog(`【釋放】釋放 ${pGen.name} 回原勢力。${out.desc}`);
                    return;
                  }
                  if (action === 'ransom') {
                    setEconomies((p) => ({
                      ...p,
                      [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold + 500 },
                    }));
                    setGenerals((prev) => prev.map((g) => (g.id === gid ? { ...g, capturedBy: null } : g)));
                    pushLog(`【贖金】釋放 ${pGen.name} 獲得 500 金！`);
                  } else if (action === 'recruit') {
                    const topMei = Math.max(60, ...ownedPlayerGenerals.map((g) => g.stats.mei));
                    const chance = Math.min(0.9, Math.max(0.2, (topMei - pGen.loyalty + 40) / 100));
                    if (Math.random() < chance) {
                      setGenerals((prev) =>
                        prev.map((g) =>
                          g.id === gid ? { ...g, capturedBy: null, owned: true, faction: playerFaction, loyalty: 80 } : g
                        )
                      );
                      const out = prisonerOutcome('recruit');
                      setEconomies((p) => ({ ...p, [playerFaction]: { ...p[playerFaction], reputation: Math.min(100, (p[playerFaction].reputation ?? 70) + out.reputation) } }));
                      pushLog(`【招降成功】${pGen.name} 歸順我軍！${out.desc}`);
                    } else {
                      pushLog(`【招降失敗】${pGen.name} 忠貞不屈（可先用離間降忠誠）。`);
                    }
                  } else if (action === 'execute') {
                    const out = prisonerOutcome('execute');
                    setGenerals((prev) => prev.filter((g) => g.id !== gid).map((g) => g.owned && g.faction === playerFaction ? { ...g, loyalty: Math.max(0, g.loyalty + out.loyaltyAll) } : g));
                    setEconomies((p) => ({ ...p, [playerFaction]: { ...p[playerFaction], reputation: Math.max(0, (p[playerFaction].reputation ?? 70) + out.reputation) } }));
                    pushLog(`【斬首】處決 ${pGen.name}，敵方全軍士氣 -20！${out.desc}`);
                  } else {
                    pushLog(`【羈押】繼續關押 ${pGen.name}。`);
                  }
                }}
              />
            )}

            {activeTab === 'recruit' && (
              <RecruitAndShopPanel
                mode={config.mode}
                economy={playerEcon}
                allGenerals={generals}
                recruitCityName={selectedNode?.owner === playerFaction ? selectedNode.name : undefined}
                shopSlots={shopSlots}
                shopRefreshSec={shopRefreshSec}
                gachaPity={gachaPity}
                shopSaleActive={activeEvent?.id === 'shop_sale'}
                onRecruitTroops={handleRecruitTroops}
                onTrainUpgrade={handleTrainUpgrade}
                onBuyGeneral={handleBuyGeneral}
                onRefreshShop={() => {
                  if (playerEcon.gold < 100) return;
                  setEconomies((p) => ({
                    ...p,
                    [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold - 100 },
                  }));
                  setShopSlots(rollShopSlots(generals));
                  setShopRefreshSec(60);
                }}
                onGachaPull={handleGachaPull}
                onBuyEquipment={(eqId) => {
                  const item = EQUIPMENT_LIST.find((e) => e.id === eqId);
                  if (!item || playerEcon.gold < item.costGold) return;
                  setEconomies((p) => ({
                    ...p,
                    [playerFaction]: {
                      ...p[playerFaction],
                      gold: p[playerFaction].gold - item.costGold,
                      inventoryEquipment: [...p[playerFaction].inventoryEquipment, eqId],
                    },
                  }));
                  pushLog(`【神兵名馬】購入 ${item.name}，可於武將介面裝備！`);
                }}
                onBuyItem={(itemId) => {
                  const def = BATTLE_ITEM_MAP[itemId];
                  if (!def || playerEcon.gold < def.price) return;
                  setEconomies((p) => ({
                    ...p,
                    [playerFaction]: {
                      ...p[playerFaction],
                      gold: p[playerFaction].gold - def.price,
                      items: { ...(p[playerFaction].items || {}), [itemId]: (p[playerFaction].items?.[itemId] || 0) + 1 },
                    },
                  }));
                  pushLog(`【道具】購入 ${def.name}（背包 ${(playerEcon.items?.[itemId] || 0) + 1} 個），戰鬥中可用。`);
                }}
              />
            )}

            {activeTab === 'diplomacy' && (
              <DiplomacyPanel
                playerFaction={playerFaction}
                activeFactions={
                  config.mode === 'battle_royale'
                    ? (Object.keys(FACTION_META) as FactionId[]).filter((f) => f !== 'neutral')
                    : ['wei', 'shu', 'wu', 'qun']
                }
                relations={relations}
                holdsEmperor={holdsEmperor}
                actionPoints={playerEcon.actionPoints}
                turn={turn}
                mode={config.mode}
                nowMs={nowMs}
                onDiplomacyAction={(target, action) => {
                  const cost = action.startsWith('edict_') ? 2 : 1;
                  if (!consumeAp(cost)) return;
                  if (action === 'truce' || action === 'edict_truce') {
                    setRelations((prev) => [
                      ...prev.filter((r) => !(r.factionA === playerFaction && r.factionB === target)),
                      config.mode === 'battle_royale'
                        // 大亂鬥看 untilMs 過期；untilTurn 只是型別要求的佔位值
                        ? { factionA: playerFaction, factionB: target, status: 'truce', untilTurn: turn, untilMs: Date.now() + 180000 }
                        : { factionA: playerFaction, factionB: target, status: 'truce', untilTurn: turn + 3 },
                    ]);
                    pushLog(
                      config.mode === 'battle_royale'
                        ? `【外交】與 ${FACTION_META[target].name} 達成 3 分鐘停戰！`
                        : `【外交】與 ${FACTION_META[target].name} 達成 3 回合停戰！`
                    );
                  } else if (action === 'ally') {
                    setRelations((prev) => [
                      ...prev.filter((r) => !(r.factionA === playerFaction && r.factionB === target)),
                      config.mode === 'battle_royale'
                        // 大亂鬥看 untilMs 過期；untilTurn 只是型別要求的佔位值
                        ? { factionA: playerFaction, factionB: target, status: 'ally', untilTurn: turn, untilMs: Date.now() + 300000 }
                        : { factionA: playerFaction, factionB: target, status: 'ally', untilTurn: turn + 5 },
                    ]);
                    pushLog(
                      config.mode === 'battle_royale'
                        ? `【同盟】與 ${FACTION_META[target].name} 締結 5 分鐘同盟！`
                        : `【同盟】與 ${FACTION_META[target].name} 締結 5 回合同盟！`
                    );
                  } else if (action === 'tribute') {
                    setEconomies((p) => ({
                      ...p,
                      [playerFaction]: { ...p[playerFaction], gold: p[playerFaction].gold + 250 },
                    }));
                    pushLog(`【索要貢金】向 ${FACTION_META[target].name} 勒索獲得 250 金！`);
                  } else if (action === 'persuade') {
                    const targetCities = nodes.filter((n) => n.owner === target);
                    if (targetCities.length === 1) {
                      setNodes((prev) => prev.map((n) => (n.owner === target ? { ...n, owner: playerFaction } : n)));
                      pushLog(`【勸降成功】${FACTION_META[target].name} 僅剩孤城，舉城投降！`);
                    } else {
                      pushLog(`【勸降失敗】${FACTION_META[target].name} 仍有 ${targetCities.length} 座城池，拒絕投降。`);
                    }
                  } else if (action === 'edict_coalition') {
                    pushLog(`【天子詔書】號召天下圍攻 ${FACTION_META[target].name}，其全軍士氣大挫！`);
                  }
                }}
                onStrategicStratagem={(target, stratId) => {
                  if (stratId === 'borrow_path') {
                    // 假途滅虢：先驗證目標與兵力再扣政令點（用目前出兵設定）
                    const border = nodes
                      .filter(
                        (n) =>
                          n.owner === target &&
                          n.neighbors.some((id) => nodes.find((x) => x.id === id)?.owner === playerFaction)
                      )
                      .map((n) => ({
                        n,
                        total: Object.values(n.garrisonTroops).reduce((a, b) => a + b, 0),
                      }))
                      .sort((a, b) => a.total - b.total);
                    const genId = marchGenIds[0] || ownedPlayerGenerals[0]?.id;
                    const troops = Math.min(marchTroops, playerEcon.troopPool[marchUnitId] || 0);
                    if (border.length === 0 || !genId || troops < 2000) {
                      pushLog('【假途滅虢】無可突襲的邊境城（或兵力不足 2000），計謀未發動。');
                      return;
                    }
                    if (!consumeAp(1)) return;
                    setEconomies((prev) => ({
                      ...prev,
                      [playerFaction]: {
                        ...prev[playerFaction],
                        troopPool: {
                          ...prev[playerFaction].troopPool,
                          [marchUnitId]: Math.max(0, (prev[playerFaction].troopPool[marchUnitId] || 0) - troops),
                        },
                      },
                    }));
                    const dest = border[0].n;
                    pushLog(`【假途滅虢】借道突襲 ${FACTION_META[target].name} 邊境弱城 ${dest.name}！`);
                    triggerBattle(dest, playerFaction, [genId], marchUnitId, troops, marchFormation, true, config.mode === 'battle_royale');
                    return;
                  }
                  if (stratId === 'secret_chencang') {
                    if (!consumeAp(1)) return;
                    setChencangReady(true);
                    pushLog('【暗度陳倉】已備妥：下次出兵無視關隘封鎖（一次）。');
                    return;
                  }
                  if (!consumeAp(1)) return;
                  if (stratId === 'burn_food') {
                    setEconomies((p) => ({
                      ...p,
                      [target]: { ...p[target], food: Math.max(0, p[target].food - 400) },
                    }));
                    pushLog(`【燒糧】成功焚毀 ${FACTION_META[target].name} 400 糧草！`);
                  } else if (stratId === 'sow_discord') {
                    setGenerals((prev) =>
                      prev.map((g) => (g.faction === target ? { ...g, loyalty: Math.max(10, g.loyalty - 20) } : g))
                    );
                    pushLog(`【離間】${FACTION_META[target].name} 武將忠誠全體 -20！`);
                  } else if (stratId === 'cut_supply') {
                    setEconomies((p) => ({
                      ...p,
                      [playerFaction]: { ...p[playerFaction], food: p[playerFaction].food + 300, gold: p[playerFaction].gold + 200 },
                    }));
                    pushLog(`【釜底抽薪】切斷 ${FACTION_META[target].name} 補給線，並掠奪 300 糧＋200 金！`);
                  } else if (stratId === 'raid_supply') {
                    // 第六輪：劫糧道（大地圖版）——劫斷敵方糧道，敵方糧 −400，我方糧 +300、金 +100
                    setEconomies((p) => ({
                      ...p,
                      [target]: { ...p[target], food: Math.max(0, p[target].food - 400) },
                      [playerFaction]: { ...p[playerFaction], food: p[playerFaction].food + 300, gold: p[playerFaction].gold + 100 },
                    }));
                    pushLog(`【劫糧道】劫斷 ${FACTION_META[target].name} 糧道！敵方糧 −400，我方掠得 300 糧＋100 金！`);
                  } else if (stratId === 'drive_tiger') {
                    pushLog(`【驅虎吞狼】成功挑撥敵對 AI 勢力互相開戰 3 回合！`);
                  } else if (stratId === 'feint_east') {
                    const pNode = nodes.find((n) => n.owner === playerFaction);
                    const eNode = nodes.find((n) => n.owner === target);
                    if (pNode && eNode) {
                      const now = Date.now();
                      setMarches((prev) => [
                        ...prev,
                        {
                          id: `fake_${now}`,
                          fromNodeId: pNode.id,
                          toNodeId: eNode.id,
                          owner: playerFaction,
                          generalIds: [],
                          unitId: 't1_light_cav',
                          troops: 0,
                          formation: 'changshe',
                          startTimeMs: now,
                          arriveTimeMs: now + 12000,
                          isFake: true,
                        },
                      ]);
                    }
                    pushLog(`【聲東擊西】派出疑兵混淆 ${FACTION_META[target].name} 防線！`);
                  } else if (stratId === 'besiege_wei') {
                    pushLog(`【圍魏救趙】襲擾 ${FACTION_META[target].name} 後方，敵前線士氣 -15！`);
                  }
                }}
              />
            )}
            {activeTab === 'round7' && (<>
              <div className="sub-box">
                <div className="section-label">🔬 TP 科技研發（TP {playerEcon.tp || 0}；戰鬥傷害/勝利/攻城賺 TP，升級全軍生效）</div>
                {TECHS.map((t) => { const lv = playerEcon.techLevels?.[t.id] || 0; const cost = techCost(t, lv); return (
                  <div key={t.id} className="hint-text">{t.name} Lv{lv}/{t.maxLevel}：{t.desc}
                    <button className="btn-mini" disabled={lv >= t.maxLevel || (playerEcon.tp || 0) < cost} onClick={() => { setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], tp: (prev[playerFaction].tp || 0) - cost, techLevels: { ...(prev[playerFaction].techLevels || {}), [t.id]: lv + 1 } } })); pushLog(`【科技研發】${t.name} 升到 Lv${lv + 1}（花 ${cost} TP），全軍生效！`); playSound('coin'); }}>
                      {lv >= t.maxLevel ? '已滿級' : `研發（${cost} TP）`}
                    </button>
                  </div> ); })}
                <div className="hint-text">港口/渡口城：糧道暢通每回合回兵回氣；斷糧扣兵扣氣。糧道整備科技加強補給。</div>
              </div>
              <Round7Panel
                buildings={BUILDINGS.map((b) => {
                  const level = selectedNode?.buildings?.[b.id] ?? 0;
                  const cost = buildingCost(b.id, level);
                  const check = selectedNode ? canBuildBuilding(selectedNode, playerEcon, b.id, playerFaction) : { ok: false, reason: '先選一座己方城' };
                  return { id: b.id, name: `${b.name}（${selectedNode?.name ?? '未選城'}）`, desc: b.desc, level, maxLevel: b.maxLevel, costGold: cost.gold, costFood: cost.food, canBuild: check.ok, reason: check.reason };
                })}
                onBuild={handleBuild}
                achievements={achievements}
                reputation={reputation}
                loyaltySummary={ownedPlayerGenerals.map((g) => ({ name: g.name, loyalty: g.loyalty }))}
                supplyText={`目前糧食 ${playerEcon.food}；出征糧耗每1萬兵每格20糧，糧道被劫士氣-20。${config.scenarioObjective ? `劇本目標：${config.scenarioObjective}` : ''}`}
                diplomacyText={`名聲 ${reputation}（進貢 ${tributeCost(reputation)} 金；背叛名聲-30；聯姻聘禮 ${marriageAllianceEffect().goldCost} 金、名聲+10）`}
                diplomacyFactions={otherFactions().map((f) => ({ id: f, name: FACTION_META[f].name }))}
                tributeCostGold={tributeCost(reputation)}
                marriageCostGold={marriageAllianceEffect().goldCost}
                allyName={(() => { const r = relations.find((x) => x.status === 'ally' && (x.factionA === playerFaction || x.factionB === playerFaction) && (config.mode === 'battle_royale' ? (x.untilMs ?? 0) > Date.now() : x.untilTurn >= turn)); return r ? FACTION_META[r.factionA === playerFaction ? r.factionB : r.factionA].name : null; })()}
                onTribute={handleTribute}
                onMarriage={handleMarriage}
                onBetray={handleBetray}
                onRequestAllyHelp={handleRequestAllyHelp}
                cloudStatus={cloudStatusText()}
                onCloudUpload={handleCloudUpload}
                onCloudDownload={handleCloudDownload}
                bgmOn={bgmOn}
                bgmAudible={bgmAudible}
                onToggleBgm={() => {
                  const next = !bgmOn;
                  setBgmOn(next);
                  setBgmEnabled(next);
                  if (next) void unlockAudioAndBgm().then((playing) => setBgmAudible(playing));
                  else setBgmAudible(false);
                }}
              />
              </>)}
          </div>
        </aside>
      </div>

      {/* Tactical Square-Grid Battle Overlay */}
      {battle && (
        <BattleBoard
          battle={battle}
          onUpdateBattle={handleBattleUpdate}
          onFinishBattle={config.quickPlay ? finishQuickPlayBattle : applyBattleResult}
          onInstantSave={() => doSave('slot1')}
          onInstantLoad={() => doLoadSave('slot1')}
          onExitToLobby={() => { setBattle(null); setConfig(null); }}
        />
      )}

      {/* Defense Preset Modal */}
      {editingPresetNodeId && (() => {
        const node = nodes.find((n) => n.id === editingPresetNodeId);
        if (!node) return null;
        return (
          <DefensePresetModal
            node={node}
            ownedGenerals={ownedPlayerGenerals}
            onSave={(nid, preset: DefensePreset) => {
              setNodes((prev) => prev.map((n) => (n.id === nid ? { ...n, defensePreset: preset } : n)));
              pushLog(`【駐防預案】已更新 ${node.name} 的自動防禦預案（${preset.generalIds.length} 名武將）。`);
            }}
            onClose={() => setEditingPresetNodeId(null)}
          />
        );
      })()}

      {/* Quest List Modal (Reserved for future Google Login sync + current session tasks) */}
      {showQuestModal && (
        <div className="modal-overlay" onClick={() => setShowQuestModal(false)}>
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>📋 任務清單（本局武將挑戰任務｜Google 帳號雲端任務預留區）</h3>
              <button className="btn-mini" onClick={() => setShowQuestModal(false)}>
                關閉
              </button>
            </div>
            <div className="sub-box" style={{ marginBottom: 10 }}>
              <div className="hint-text">
                👤 帳號狀態：訪客模式（日後串接 Google 登入後，跨局每日／每週任務與成就將顯示於此並自動存檔）
              </div>
            </div>
            <div className="unit-list">
              {ownedPlayerGenerals.map((g) => (
                <div key={g.id} className="unit-row">
                  <div>
                    <strong>{g.name}</strong> <span className="badge">Lv.{g.level}</span>
                    <div className="unit-stats">
                      攻城 {g.tasks.siegesWon}/{UPGRADE_TASK_THRESHOLDS.siege}｜單挑勝 {g.tasks.duelsWon}/{UPGRADE_TASK_THRESHOLDS.duelWin}｜計謀命中 {g.tasks.stratagemsHit}/{UPGRADE_TASK_THRESHOLDS.stratagemHit}｜殲敵 {formatTroops(g.tasks.troopsKilled)}/{formatTroops(UPGRADE_TASK_THRESHOLDS.kills)}
                    </div>
                  </div>
                  <span className="hint-text">達成免費升 1 級</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showFirstGuide && (
        <div className="first-guide-bar" role="note">
          <span>{FIRST_GAME_GUIDE_STEPS[firstGuideStep]}</span>
          <span className="first-guide-actions">
            {firstGuideStep < FIRST_GAME_GUIDE_STEPS.length - 1 ? (
              <button className="btn-primary btn-sm" onClick={() => setFirstGuideStep(firstGuideStep + 1)}>下一步 →</button>
            ) : (
              <button className="btn-primary btn-sm" onClick={() => { markFirstGuideDone(); setShowFirstGuide(false); }}>懂了，開始玩</button>
            )}
            <button className="btn-mini" title="關閉引導，之後不再出現" onClick={() => { markFirstGuideDone(); setShowFirstGuide(false); }}>關閉引導 ✕</button>
          </span>
        </div>
      )}

      {/* Victory / Defeat Banner */}
      {winnerBanner && (
        <div className="modal-overlay">
          <div className="modal-card">
            <h2>戰局結算</h2>
            <p>{winnerBanner}</p>
            <button className="btn-primary" onClick={() => setConfig(null)}>
              返回大廳開啟新戰局
            </button>
          </div>
        </div>
      )}

      {/* 第四輪：教學／存檔／戰績視窗 */}
      {replaySteps && <ReplayViewer steps={replaySteps} onClose={() => setReplaySteps(null)} />}
      {showTutorial && <TutorialModal onClose={() => setShowTutorial(false)} />}
      {showHowTo && <HowToPlayModal onClose={() => setShowHowTo(false)} />}
      {attackSetup &&
        (() => {
          const origin = nodes.find((n) => n.id === attackSetup.originId);
          const target = nodes.find((n) => n.id === attackSetup.targetId);
          if (!origin || !target) return null;
          return (
            <AttackSetupModal
              origin={origin}
              target={target}
              generals={ownedPlayerGenerals}
              allGenerals={generals}
              nodes={nodes}
              troopPool={playerEcon.troopPool}
              initialFormation={marchFormation}
              onCancel={() => setAttackSetup(null)}
              onConfirm={(assignments, formation, bypass, extras) =>
                handleLaunchAttack(origin, target, assignments, formation, bypass, extras)
              }
            />
          );
        })()}
{storyChapterId && (() => {
        const chapter = STORY_CHAPTERS.find((c) => c.id === storyChapterId);
        if (!chapter) return null;
        return (
          <StorySceneModal
            chapter={chapter}
            onChoice={(choice) => {
              const applied = applyStoryChoice({ gold: playerEcon.gold, food: playerEcon.food, reputation: playerEcon.reputation ?? 70, morale: 50 }, choice);
              setEconomies((prev) => ({ ...prev, [playerFaction]: { ...prev[playerFaction], gold: applied.gold, food: applied.food, reputation: applied.reputation } }));
              pushLog(`【劇情】${chapter.title}｜${applied.log}`);
              setStoryChapterId(null);
            }}
          />
        );
      })()}
      {saveLoadMode && (
        <SaveLoadModal
          mode={saveLoadMode}
          saves={saves}
          onSave={(slotId) => doSave(slotId)}
          onLoad={(slotId) => doLoadSave(slotId)}
          onDelete={(slotId) => {
            deleteSave(slotId);
            setSaves(listSaves());
          }}
          onClose={() => setSaveLoadMode(null)}
        />
      )}
      {showRound19 && (
        <Round19Panel
          onClose={() => setShowRound19(false)}
          context={{
            playerFaction, generals, prisoners,
            gold: playerEcon.gold, food: playerEcon.food, reputation,
            selectedNodeName: selectedNode?.name,
            onDiplomacy: handleRound19Diplomacy,
            onInternal: handleRound19Internal,
            onPrisoner: handleRound19Prisoner,
          }}
          onStartCustomBattle={(map: CustomBattleMap) => {
            setShowRound19(false);
            handleStartGame({
              roomCode: 'CUSTOM', mode: 'quick', maxPlayers: 2, fillWithAi: true,
              playerFaction, selectedGeneralIds: ownedPlayerGenerals.slice(0, 3).map((g) => g.id),
              mapPreset: 'standard_3k', quickVictory: 'unify', difficulty: 'normal',
              scenarioId: null, storyMode: false, twoPlayerLocal: false, armyLevelMode: 'original',
              customBattleMap: { name: map.name, size: map.size, terrain: map.terrain, weather: map.weather, night: map.night },
              quickPlay: {
                teamSize: 1, battleKind: 'field', mapSize: map.size === 8 ? 'small' : 'standard',
                maxTurns: 12, playerFaction: playerFaction as Exclude<FactionId, 'neutral'>,
                enemyFaction: (playerFaction === 'wei' ? 'shu' : 'wei') as Exclude<FactionId, 'neutral'>,
                loadout: ownedPlayerGenerals.slice(0, 3).map((g) => ({ generalId: g.id, unitId: 't1_militia' })),
                items: { herb: 2, wine: 1, clear: 1 }, opponent: 'ai',
              },
            });
          }}
        />
      )}
      {showStats && (
        <StatsModal
          stats={careerStats}
          reports={battleReports}
          onClear={() => {
            clearStats();
            setCareerStats(loadStats());
            setBattleReports(listBattleReports());
          }}
          onClose={() => setShowStats(false)}
        />
      )}
    </div>
  );
}

export default App;
