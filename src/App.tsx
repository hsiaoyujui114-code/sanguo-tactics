import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BattleBoard } from './components/BattleBoard';
import { DefensePresetModal } from './components/DefensePresetModal';
import { DiplomacyPanel } from './components/DiplomacyPanel';
import { GeneralsPanel } from './components/GeneralsPanel';
import { Lobby } from './components/Lobby';
import { RecruitAndShopPanel } from './components/RecruitAndShopPanel';
import { StrategicMap } from './components/StrategicMap';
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
import { BattleArmyMember, createBattleState, resolveFullAutoBattle } from './engine/battleEngine';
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
  const [activeTab, setActiveTab] = useState<'city' | 'generals' | 'recruit' | 'diplomacy'>('city');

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

  // March composer state
  const [marchGenId, setMarchGenId] = useState<string>('');
  const [marchUnitId, setMarchUnitId] = useState<string>('t1_militia');
  const [marchTroops, setMarchTroops] = useState<number>(2000);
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
      originNodeId?: string
    ) => void,
    pushLog: (() => {}) as (msg: string) => void, // 佔位值，見上方註解
    shopRefreshSec,
    capitalHoldSec,
    incomingAlert,
    marches,
  });

  const wsIntentionalCloseRef = useRef(false);
  const wsReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsAttemptRef = useRef(0);
  const wsJoinRef = useRef<{ url: string; roomCode: string; faction: FactionId; maxPlayers: number } | null>(null);

  // 連線伺服器：斷線自動重連（2s、4s、8s、16s、32s，最多 5 次）；收到非字串訊息直接忽略
  const connectWs = (url: string, roomCode: string, faction: FactionId, maxPlayers: number) => {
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
          t1_militia: 4000,
          t1_light_cav: 1500,
          t1_short_bow: 1500,
          t2_heavy_spear: 1000,
        },
        actionPoints: 3,
        maxActionPoints: 3,
        kills: 0,
        score: 0,
        eliminated: false,
        inventoryEquipment: [],
      };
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

    setConfig(cfg);
    setNodes(startNodes);
    setGenerals(initGens);
    setEconomies(initEcon);
    setSelectedNodeId(playerCity?.id || initNodes[0].id);
    setMarchGenId(starterGens[0]?.id || '');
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
    setWinnerBanner(null);
    setLogs([
      `開局成功！房間代碼：${cfg.roomCode}｜模式：${
        cfg.mode === 'battle_royale' ? '大亂鬥（即時無等待）' : '快速遊戲（回合制）'
      }｜勢力：${FACTION_META[cfg.playerFaction].name}`,
    ]);

    brSecRef.current = 0;
    disconnectWs();
    if (cfg.wsUrl) {
      connectWs(cfg.wsUrl, cfg.roomCode, cfg.playerFaction, cfg.maxPlayers);
    }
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

  const ownedPlayerGenerals = useMemo(() => {
    if (!config) return [];
    // 敵方武將的 owned 是「被 AI 持有」，不是玩家的；兩種模式都要按勢力過濾
    return generals.filter((g) => g.owned && !g.capturedBy && g.faction === playerFaction);
  }, [config, generals, playerFaction]);

  const prisoners = useMemo(
    () => generals.filter((g) => g.capturedBy === playerFaction),
    [generals, playerFaction]
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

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
  const triggerBattle = (
    targetNode: MapNode,
    atkFaction: FactionId,
    atkGenIds: string[],
    atkUnitId: string,
    atkTroops: number,
    atkFormation: FormationId,
    isAutoDef: boolean,
    isAutoAtk = false,
    originNodeId?: string
  ) => {
    const attackers: BattleArmyMember[] = atkGenIds
      .map((gid) => generals.find((g) => g.id === gid))
      .filter((g): g is General => Boolean(g))
      .map((g, idx, arr) => ({
        general: g,
        unitId: atkUnitId,
        troops: Math.max(200, Math.round(atkTroops / arr.length)),
        formation: atkFormation,
      }));

    if (attackers.length === 0) {
      attackers.push({
        general: makeMilitiaGeneral(),
        unitId: atkUnitId,
        troops: Math.max(500, atkTroops),
        formation: atkFormation,
      });
    }

    // Build defenders from preset (if player city) or garrison
    const defPreset = targetNode.defensePreset;
    let defenders: BattleArmyMember[] = [];
    if (targetNode.owner === playerFaction && defPreset.generalIds.length > 0) {
      // Auto-switch if first general stamina < 30%
      const ordered = [...defPreset.generalIds].sort((a, b) => {
        const ga = generals.find((x) => x.id === a);
        const gb = generals.find((x) => x.id === b);
        const aLow = ga && ga.stamina < ga.maxStamina * 0.3 ? 1 : 0;
        const bLow = gb && gb.stamina < gb.maxStamina * 0.3 ? 1 : 0;
        return aLow - bLow;
      });
      const poolAvailable = Math.min(
        defPreset.maxTroops,
        Object.values(playerEcon.troopPool).reduce((s, v) => s + v, 0) || 1000
      );
      const chosenGens = ordered
        .slice(0, 2)
        .map((id) => generals.find((g) => g.id === id))
        .filter((g): g is General => Boolean(g));
      defenders = chosenGens.map((g) => ({
        general: g,
        unitId: 't2_heavy_spear',
        troops: Math.max(300, Math.round(poolAvailable / Math.max(1, chosenGens.length))),
        formation: 'yulin',
      }));
    } else if (targetNode.owner !== 'neutral') {
      const defTotal = Object.values(targetNode.garrisonTroops).reduce((s, v) => s + v, 0);
      const aiDefGens = generals.filter((g) => g.faction === targetNode.owner && !g.capturedBy).slice(0, 2);
      if (defTotal <= 0 && targetNode.owner === playerFaction) {
        // Unprotected city penalty: only 500 T1 militia!
        defenders = [{ general: makeMilitiaGeneral(), unitId: 't1_militia', troops: 500 }];
      } else {
        defenders = (aiDefGens.length > 0 ? aiDefGens : [makeMilitiaGeneral()]).map((g, _, arr) => ({
          general: g,
          unitId: Object.keys(targetNode.garrisonTroops)[0] || 't1_militia',
          troops: Math.max(500, Math.round((defTotal || 1500) / arr.length)),
        }));
      }
    } else {
      const neutralTotal = Object.values(targetNode.garrisonTroops).reduce((s, v) => s + v, 0) || 800;
      defenders = [{ general: makeMilitiaGeneral(), unitId: 't1_militia', troops: neutralTotal }];
    }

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
      isAutoAttacker: isAutoAtk,
      isAutoDefender: isAutoDef,
      defensePreset: defPreset,
      originNodeId,
      moraleBonus: { attacker: emperorMorale(atkFaction), defender: emperorMorale(targetNode.owner) },
    });

    if (isAutoAtk && isAutoDef) {
      const resolved = resolveFullAutoBattle(bState);
      applyBattleResult(resolved);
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
    if (updated.tasks.troopsKilled >= T.kills) grant('kills', `累計殲敵 ${T.kills.toLocaleString()} 兵`);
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
            gateHp: Math.max(500, Math.round(n.maxGateHp * 0.5)),
            wallHp: Math.max(1000, Math.round(n.maxWallHp * 0.6)),
            garrisonTroops:
              Object.keys(attackerSurvivors).length > 0 ? attackerSurvivors : { t1_militia: 500 },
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
        }
      }
      if (defE && finalBattle.defenderFaction !== 'neutral') {
        defE.kills += summary.attackerLosses;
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
        if ((finalBattle.duelWinsByGeneral[g.id] || 0) > 0) {
          battleLogs.push(
            `【單挑】${g.name} 本戰單挑獲勝 ${finalBattle.duelWinsByGeneral[g.id]} 次！（累計 ${updated.tasks.duelsWon} 勝）`
          );
        }
        // Auto level-up on EXP or task milestone
        while (updated.level < 30 && updated.exp >= updated.level * 100) {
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
        battleLogs.push(`【俘虜】${g.name} 戰敗被俘！`);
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
    for (const line of battleLogs) pushLog(line);
    pushLog(
      isDraw
        ? `【戰報】雙方同歸於盡，平手！${finalBattle.targetNodeName} 仍由 ${FACTION_META[finalBattle.defenderFaction].name} 守住。`
        : atkWon
        ? `【戰報】${FACTION_META[finalBattle.attackerFaction].name} 攻克 ${finalBattle.targetNodeName}！（攻損 ${summary.attackerLosses}／守損 ${summary.defenderLosses}）`
        : `【戰報】${FACTION_META[finalBattle.defenderFaction].name} 成功守住 ${finalBattle.targetNodeName}！`
    );

    // 戰後若玩家失去所有城池，立即判敗（不只在回合結束時檢查）
    if (!nextNodes.some((n) => n.owner === playerFaction)) {
      setWinnerBanner('敗北：我方已失去所有城池。');
    }
    setBattle(null);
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
              next[n.owner].gold += Math.round(n.taxGold * 0.4 * emperorMult);
              next[n.owner].food += Math.round(n.taxFood * 0.4 * foodMult);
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
              gold: prev[L.playerFaction].gold + DIPLOMACY_EFFECTS.ally.tradeBonus,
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
            setWinnerBanner(`勝利！30 分鐘積分結算第一（${top.score} 分：${top.cities} 城＋殲敵 ${top.kills}）！`);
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
      if (alertActive && now >= alertActive.expiresAtMs) {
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
            L.pushLog(`部隊抵達友城 ${target.name}，守軍 +${m.troops}。`);
          } else if (target.owner === L.playerFaction && m.owner !== L.playerFaction) {
            // 敵軍來襲：已有警報在等處理時不覆蓋舊警報（舊的會憑空消失），改由自動防禦立即迎戰
            if (alertActive || alertSetThisTick) {
              L.pushLog(`⚠️ 另一路${FACTION_META[m.owner].name} 軍同時兵臨 ${target.name}，自動防禦立即迎戰！`);
              L.triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, true, m.fromNodeId);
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
              });
              alertSetThisTick = true;
              L.pushLog(`⚠️ 【十秒警報】${FACTION_META[m.owner].name} 軍兵臨 ${target.name}！`);
            }
          } else if (m.owner === L.playerFaction) {
            L.triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, false, m.fromNodeId);
          } else {
            L.triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, true, m.fromNodeId);
          }
        } else {
          remaining.push(m);
        }
      }
      setMarches(remaining);

      // 7. Occasional AI march in Battle Royale (every 22s)
      if (secCounter % 22 === 0 && cfg.fillWithAi) {
        const aiNodes = L.nodes.filter((n) => n.owner !== 'neutral' && n.owner !== L.playerFaction);
        if (aiNodes.length > 0) {
          const from = aiNodes[Math.floor(Math.random() * aiNodes.length)];
          const targets = from.neighbors
            .map((id) => L.nodes.find((n) => n.id === id))
            .filter((n): n is MapNode => Boolean(n && n.owner !== from.owner));
          // Respect 3-min newbie protection
          const neutralOnly = protSec > 0 ? targets.filter((t) => t.owner === 'neutral') : targets;
          // 停戰／同盟期間 AI 不進攻玩家城池（DIPLOMACY_EFFECTS.truce.blocksAttackTurns）
          const validTargets = DIPLOMACY_EFFECTS.truce.blocksAttackTurns
            ? neutralOnly.filter((t) => {
                if (t.owner !== L.playerFaction) return true;
                return !L.relations.some(
                  (r) =>
                    (r.status === 'truce' || r.status === 'ally') &&
                    ((r.factionA === from.owner && r.factionB === L.playerFaction) ||
                      (r.factionB === from.owner && r.factionA === L.playerFaction)) &&
                    (r.untilMs === undefined || now < r.untilMs)
                );
              })
            : neutralOnly;
          if (validTargets.length > 0) {
            const to = validTargets[Math.floor(Math.random() * validTargets.length)];
            const aiGen = L.generals.find((g) => g.faction === from.owner && !g.capturedBy);
            setMarches((prev) => [
              ...prev,
              {
                id: `ai_m_${now}`,
                fromNodeId: from.id,
                toNodeId: to.id,
                owner: from.owner,
                generalIds: aiGen ? [aiGen.id] : [],
                unitId: 't1_militia',
                troops: 1500,
                formation: 'yulin',
                startTimeMs: now,
                arriveTimeMs: now + 20000,
              },
            ]);
          }
        }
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
                gateHp: Math.min(n.maxGateHp, n.gateHp + 800),
                wallHp: Math.min(n.maxWallHp, n.wallHp + 1200),
              }
            : n
        )
      );
      pushLog(`【修城】${selectedNode.name} 城門 +800 HP、城牆 +1200 HP。`);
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
            ? { ...g, stamina: Math.min(g.maxStamina, g.stamina + 25) }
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
      pushLog(`【偵察】${selectedNode.name} 守軍兵力約 ${total} 人。`);
    }
  };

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

    const gen = ownedPlayerGenerals.find((g) => g.id === marchGenId) || ownedPlayerGenerals[0];
    if (!gen) {
      pushLog('沒有可用武將出征！');
      return;
    }
    if (gen.restTurns > 0) {
      pushLog(`${gen.name} 體力歸零休養中（剩 ${gen.restTurns} 回合）。`);
      return;
    }
    const available = playerEcon.troopPool[marchUnitId] || 0;
    // 出征兵力同時受總兵池與出發城守軍限制：部隊是從該城實際開出去的，
    // 不能只扣總池、讓出發城守軍永遠不變（實測漢中恆 2300 就是這個缺口）
    const garrisonAvailable = selectedNode.garrisonTroops[marchUnitId] || 0;
    const troops = Math.min(available, garrisonAvailable, marchTroops, getCommandCap(gen));
    if (troops < 200) {
      pushLog(
        garrisonAvailable < 200
          ? `${selectedNode.name} 城內 ${UNIT_MAP[marchUnitId]?.name} 守軍僅 ${garrisonAvailable}，不足出兵（請先調兵或徵兵入城）。`
          : `總兵力池中 ${UNIT_MAP[marchUnitId]?.name} 兵力不足（目前 ${available}）。請先徵兵！`
      );
      return;
    }
    if (garrisonAvailable < Math.min(marchTroops, getCommandCap(gen))) {
      pushLog(`【出征】${selectedNode.name} 該兵種守軍僅 ${garrisonAvailable}，實際出兵 ${troops}。`);
    }

    if (!consumeAp(1)) return;

    // 出兵當下從總兵力池扣除（結算時生還者歸隊，不再重複扣），同時扣出發城守軍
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
    setNodes((prev) =>
      prev.map((n) =>
        n.id === selectedNode.id
          ? {
              ...n,
              garrisonTroops: {
                ...n.garrisonTroops,
                [marchUnitId]: Math.max(0, (n.garrisonTroops[marchUnitId] || 0) - troops),
              },
            }
          : n
      )
    );
    // 暗度陳倉戰略計謀用掉一次就消耗（勾選框的 +25 體照算）
    if (chencangReady) setChencangReady(false);

    // Stamina cost: 8 per node (+25 if 暗度陳倉, ×1.5 in winter, ×0.6 if 木牛流馬 in pool)
    const hasMuniu = (playerEcon.troopPool['t3_muniuliuma'] || 0) >= 200;
    let stamCost = 8 + (bypassPass ? 25 : 0);
    if (weather === 'winter') stamCost = Math.round(stamCost * 1.5);
    if (hasMuniu) stamCost = Math.round(stamCost * 0.6);

    setGenerals((prev) =>
      prev.map((g) => (g.id === gen.id ? { ...g, stamina: Math.max(0, g.stamina - stamCost) } : g))
    );

    if (config.mode === 'battle_royale') {
      const uDef = UNIT_MAP[marchUnitId];
      let sec = uDef.category === 'cavalry' ? 15 : uDef.category === 'siege' ? 35 : 20;
      if (marchFormation === 'changshe') sec = Math.round(sec * 0.7);
      if (bypassPass && gen.id === 'dengai') sec = Math.round(sec * 0.5);
      const now = Date.now();
      setMarches((prev) => [
        ...prev,
        {
          id: `m_${now}`,
          fromNodeId: selectedNode.id,
          toNodeId: targetNode.id,
          owner: playerFaction,
          generalIds: [gen.id],
          unitId: marchUnitId,
          troops,
          formation: marchFormation,
          startTimeMs: now,
          arriveTimeMs: now + sec * 1000,
          bypassPass: bypass,
        },
      ]);
      pushLog(`【出征】${gen.name} 率 ${troops} ${uDef.name} 開赴 ${targetNode.name}（預計 ${sec} 秒抵達）。`);
    } else {
      // Quick mode: immediate battle if enemy/neutral
      if (targetNode.owner === playerFaction) {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === targetNode.id
              ? {
                  ...n,
                  garrisonTroops: {
                    ...n.garrisonTroops,
                    [marchUnitId]: (n.garrisonTroops[marchUnitId] || 0) + troops,
                  },
                }
              : n
          )
        );
        pushLog(`【調兵】${gen.name} 移駐 ${targetNode.name}，守軍 +${troops}。`);
      } else {
        triggerBattle(targetNode, playerFaction, [gen.id], marchUnitId, troops, marchFormation, true, false, selectedNode.id);
      }
    }
  };

  // End Turn (Quick Mode)
  const handleEndQuickTurn = () => {
    const nextTurn = turn + 1;
    setTurn(nextTurn);

    // 1. Weather & Random Event every 3 turns
    let nextWeather = weather;
    if (nextTurn % 3 === 1) {
      nextWeather = WEATHERS[Math.floor(Math.random() * WEATHERS.length)];
      setWeather(nextWeather);
      const ev = RANDOM_EVENT_TEMPLATES[Math.floor(Math.random() * RANDOM_EVENT_TEMPLATES.length)];
      setActiveEvent({ ...ev, remainingTurns: 2 });
      pushLog(`【天氣切換】${WEATHER_INFO[nextWeather].name}｜【突發詞條】${ev.name}：${ev.desc}`);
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
    const winterUpkeep = nextWeather === 'winter' ? 1.5 : 1.0;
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
      const hasMuniu = (econ.troopPool['t3_muniuliuma'] || 0) >= 200;
      let upkeep = 0;
      for (const [uid, cnt] of Object.entries(econ.troopPool)) {
        const uDef = UNIT_MAP[uid];
        if (uDef && cnt > 0) upkeep += Math.round((cnt / 1000) * uDef.upkeepFood * winterUpkeep);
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

    // 3. Tick rest turns
    setGenerals((prev) =>
      prev.map((g) => ({
        ...g,
        restTurns: Math.max(0, g.restTurns - 1),
        stamina: g.restTurns === 1 ? Math.round(g.maxStamina * 0.5) : g.stamina,
      }))
    );

    // 4. Simple AI opponent expansion step
    const aiFactions = (['wei', 'shu', 'wu', 'qun'] as FactionId[]).filter((f) => f !== playerFaction);
    for (const af of aiFactions) {
      const afNodes = nodes.filter((n) => n.owner === af);
      if (afNodes.length === 0) continue;
      // Check truce/ally with player
      const rel = relations.find(
        (r) =>
          ((r.factionA === af && r.factionB === playerFaction) ||
            (r.factionB === af && r.factionA === playerFaction)) &&
          r.untilTurn >= nextTurn
      );
      const from = afNodes[Math.floor(Math.random() * afNodes.length)];
      const candidates = from.neighbors
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is MapNode => Boolean(n && n.owner !== af));
      const target = candidates.find((c) => c.owner === 'neutral') || (!rel ? candidates[0] : undefined);
      if (target && Math.random() < 0.4) {
        if (target.owner === 'neutral') {
          setNodes((prev) =>
            prev.map((n) => (n.id === target.id ? { ...n, owner: af, garrisonTroops: { t1_militia: 1200 } } : n))
          );
          pushLog(`【AI 動向】${FACTION_META[af].name} 軍佔領了中立據點 ${target.name}。`);
        } else if (target.owner === playerFaction) {
          pushLog(`【敵軍來襲】${FACTION_META[af].name} 軍進攻我方 ${target.name}！`);
          const aiGen = generals.find((g) => g.faction === af && !g.capturedBy);
          triggerBattle(target, af, aiGen ? [aiGen.id] : [], 't1_militia', 1800, 'yulin', false, true);
          break;
        }
      }
    }

    // 5. Check Quick Mode Victory Conditions
    const playerCities = nodes.filter((n) => n.owner === playerFaction);
    if (playerCities.length === 0) {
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
    } else if (config.quickVictory === 'kill_30000' && playerEcon.kills >= 30000) {
      setWinnerBanner(`勝利！累計殲滅敵軍突破 30,000 兵！`);
    }
  };

  // Economy / Generals / Shop callbacks
  const handleRecruitTroops = (unitId: string, amount: number) => {
    const uDef = UNIT_MAP[unitId];
    if (!uDef) return;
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
      pushLog(`【徵兵】招募 ${amount} 名 ${uDef.name} 進入總兵力池與 ${selectedNode.name} 守軍（花費 ${cost} 金）。`);
    } else {
      pushLog(`【徵兵】招募 ${amount} 名 ${uDef.name} 進入總兵力池（花費 ${cost} 金）。`);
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
    pushLog(`【兵種訓練】${amount} 名 ${fromDef.name} 升級為 ${toDef.name}！`);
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

  const totalPoolTroops = Object.values(playerEcon.troopPool).reduce((s, v) => s + v, 0);
  const ownedCityCount = nodes.filter((n) => n.owner === playerFaction).length;

  return (
    <div className="app-shell">
      {/* Top HUD */}
      <header className="top-hud">
        <div className="hud-left">
          <strong className="brand">三國戰棋</strong>
          <span className={`badge f-${playerFaction}`}>{FACTION_META[playerFaction].name}軍</span>
          <span className="badge">房間 {config.roomCode}{wsConnected ? ' 🟢連線' : ''}</span>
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
          <span className="badge">天氣：{WEATHER_INFO[weather].name}</span>
          {holdsEmperor && (
            <span className="badge highlight">👑 挾天子・收入×{EMPEROR_HOLDER_BONUS.taxMult}</span>
          )}
          {activeEvent && <span className="badge warn">詞條：{activeEvent.name}</span>}
        </div>

        <div className="hud-right">
          <span>💰 {playerEcon.gold} 金</span>
          <span>🌾 {playerEcon.food} 糧</span>
          <span>⚔️ 總兵池 {totalPoolTroops}</span>
          <span>🏯 城池 {ownedCityCount}</span>
          <span>💀 殲敵 {playerEcon.kills}</span>
          {config.mode === 'quick' && (
            <button className="btn-primary btn-sm" onClick={handleEndQuickTurn}>
              結束回合 ▶
            </button>
          )}
          <button className="btn-gold-outline btn-sm" onClick={() => setShowQuestModal(true)}>
            📋 任務清單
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
            {FACTION_META[incomingAlert.attackerFaction].name} 軍（{incomingAlert.attackerTroops} 兵）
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
                  incomingAlert.fromNodeId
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
                          <label>
                            領軍武將
                            <select value={marchGenId} onChange={(e) => setMarchGenId(e.target.value)}>
                              {ownedPlayerGenerals.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name} (Lv.{g.level} 體{g.stamina} 上限{getCommandCap(g)})
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            出戰兵種（以出發城內守軍為準）
                            <select value={marchUnitId} onChange={(e) => setMarchUnitId(e.target.value)}>
                              {Object.entries(selectedNode.garrisonTroops)
                                .filter(([, cnt]) => cnt > 0)
                                .map(([uid, cnt]) => (
                                  <option key={uid} value={uid}>
                                    {UNIT_MAP[uid]?.name}（城內 {cnt}／總池 {playerEcon.troopPool[uid] || 0}）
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
                              min={500}
                              max={20000}
                              step={500}
                              value={marchTroops}
                              onChange={(e) => setMarchTroops(Number(e.target.value))}
                            />
                          </label>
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
                            return (
                              <button
                                key={nb.id}
                                className={nb.owner === playerFaction ? 'btn-secondary btn-sm' : 'btn-danger btn-sm'}
                                onClick={() => handleLaunchMarch(nb)}
                              >
                                {nb.owner === playerFaction ? '調兵→' : '進攻→'} {nb.name} (
                                {FACTION_META[nb.owner].name})
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="btn-wrap" style={{ marginTop: 8 }}>
                      <button className="btn-secondary btn-sm" onClick={() => handleDomestic('scout')}>
                        偵察敵城（耗 1 政令）
                      </button>
                      <span className="hint-text">請先點擊己方相鄰城池發起進攻。</span>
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
                economy={playerEcon}
                shopSaleActive={activeEvent?.id === 'shop_sale'}
                onUpgradeGeneralGold={(gid) => {
                  const g = generals.find((x) => x.id === gid);
                  if (!g || g.level >= 30) return;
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
                    setGenerals((prev) => prev.map((g) => (g.id === gid ? { ...g, capturedBy: null } : g)));
                    pushLog(`【釋放】釋放 ${pGen.name} 回原勢力。`);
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
                      pushLog(`【招降成功】${pGen.name} 歸順我軍！`);
                    } else {
                      pushLog(`【招降失敗】${pGen.name} 忠貞不屈（可先用離間降忠誠）。`);
                    }
                  } else if (action === 'execute') {
                    setGenerals((prev) => prev.filter((g) => g.id !== gid));
                    pushLog(`【斬首】處決 ${pGen.name}，敵方全軍士氣 -20！`);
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
                    const genId = marchGenId || ownedPlayerGenerals[0]?.id;
                    const troops = Math.min(marchTroops, playerEcon.troopPool[marchUnitId] || 0);
                    if (border.length === 0 || !genId || troops < 200) {
                      pushLog('【假途滅虢】無可突襲的邊境城（或兵力不足 200），計謀未發動。');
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
          </div>
        </aside>
      </div>

      {/* Tactical Square-Grid Battle Overlay */}
      {battle && (
        <BattleBoard
          battle={battle}
          onUpdateBattle={setBattle}
          onFinishBattle={applyBattleResult}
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
                      攻城 {g.tasks.siegesWon}/{UPGRADE_TASK_THRESHOLDS.siege}｜單挑勝 {g.tasks.duelsWon}/{UPGRADE_TASK_THRESHOLDS.duelWin}｜計謀命中 {g.tasks.stratagemsHit}/{UPGRADE_TASK_THRESHOLDS.stratagemHit}｜殲敵 {g.tasks.troopsKilled}/{UPGRADE_TASK_THRESHOLDS.kills.toLocaleString()}
                    </div>
                  </div>
                  <span className="hint-text">達成免費升 1 級</span>
                </div>
              ))}
            </div>
          </div>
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
    </div>
  );
}

export default App;
