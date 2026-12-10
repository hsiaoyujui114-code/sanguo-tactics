import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BattleBoard } from './components/BattleBoard';
import { DefensePresetModal } from './components/DefensePresetModal';
import { DiplomacyPanel } from './components/DiplomacyPanel';
import { GeneralsPanel } from './components/GeneralsPanel';
import { Lobby } from './components/Lobby';
import { RecruitAndShopPanel } from './components/RecruitAndShopPanel';
import { StrategicMap } from './components/StrategicMap';
import { EQUIPMENT_LIST, RANDOM_EVENT_TEMPLATES, WEATHER_INFO } from './data/equipment';
import { applyLevelUp, createInitialGenerals, getCommandCap, getShopPrice } from './data/generals';
import { createMapNodes, FACTION_META } from './data/maps';
import { canLearnStratagem, getMaxStratagemSlots } from './data/stratagems';
import { UNIT_MAP } from './data/units';
import { BattleArmyMember, createBattleState, resolveFullAutoBattle } from './engine/battleEngine';
import {
  BattleState,
  DefensePreset,
  DiplomacyRelation,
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
  const pool = allGenerals.filter((g) => !g.isStarter);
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
    const factions: FactionId[] = ['wei', 'shu', 'wu', 'qun'];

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

    // Assign player's starter city default defense preset
    const starterGens = initGens.filter((g) => g.owned && g.faction === cfg.playerFaction);
    const playerCity = initNodes.find((n) => n.owner === cfg.playerFaction);
    if (playerCity && starterGens.length > 0) {
      playerCity.defensePreset.generalIds = starterGens.slice(0, 2).map((g) => g.id);
    }

    setConfig(cfg);
    setNodes(initNodes);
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

    if (cfg.wsUrl) {
      try {
        const ws = new WebSocket(cfg.wsUrl);
        ws.onopen = () => {
          setWsConnected(true);
          ws.send(JSON.stringify({ type: 'join', roomCode: cfg.roomCode, faction: cfg.playerFaction }));
        };
        ws.onmessage = (ev) => {
          try {
            const data = JSON.parse(ev.data);
            if (data.type === 'chat' || data.type === 'system') {
              pushLog(`[連線] ${data.message}`);
            }
          } catch {
            // ignore
          }
        };
        ws.onclose = () => setWsConnected(false);
        wsRef.current = ws;
      } catch {
        setWsConnected(false);
      }
    }
  };

  useEffect(() => {
    return () => {
      wsRef.current?.close();
    };
  }, []);

  const playerFaction = config?.playerFaction || 'shu';
  const playerEcon = economies[playerFaction];

  const ownedPlayerGenerals = useMemo(() => {
    if (!config) return [];
    return generals.filter(
      (g) =>
        g.owned &&
        !g.capturedBy &&
        (config.mode === 'battle_royale' || g.faction === playerFaction)
    );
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
    isAutoAtk = false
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
    });

    if (isAutoAtk && isAutoDef) {
      const resolved = resolveFullAutoBattle(bState);
      applyBattleResult(resolved);
    } else {
      setBattle(bState);
    }
  };

  const applyBattleResult = (finalBattle: BattleState) => {
    const atkWon = finalBattle.winner === 'attacker';
    const summary = finalBattle.summary || {
      attackerLosses: 0,
      defenderLosses: 0,
      capturedGeneralIds: [],
      goldLooted: 0,
    };

    // Update node ownership & gate HP
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== finalBattle.targetNodeId) return n;
        if (atkWon) {
          return {
            ...n,
            owner: finalBattle.attackerFaction,
            gateHp: Math.max(500, Math.round(n.maxGateHp * 0.5)),
            wallHp: Math.max(1000, Math.round(n.maxWallHp * 0.6)),
            garrisonTroops: { t1_militia: 1000 },
            hasTreasureBox: false,
          };
        }
        return {
          ...n,
          gateHp: Math.max(0, finalBattle.gateHp),
          wallHp: Math.max(0, finalBattle.wallHp),
        };
      })
    );

    // Update economies (deduct losses from global troop pool, award kills & bounty)
    setEconomies((prev) => {
      const next = structuredClone(prev);
      const atkE = next[finalBattle.attackerFaction];
      const defE = next[finalBattle.defenderFaction];

      if (atkE) {
        atkE.kills += summary.defenderLosses;
        // Deduct attacker losses from pool
        let rem = summary.attackerLosses;
        for (const uid of Object.keys(atkE.troopPool)) {
          const take = Math.min(atkE.troopPool[uid], rem);
          atkE.troopPool[uid] -= take;
          rem -= take;
          if (rem <= 0) break;
        }
        if (atkWon) {
          const bountyMult =
            bountyFaction && finalBattle.defenderFaction === bountyFaction ? 1.5 : 1.0;
          atkE.gold += Math.round(summary.goldLooted * bountyMult);
          // Treasure box reward
          const tNode = nodes.find((n) => n.id === finalBattle.targetNodeId);
          if (tNode?.hasTreasureBox) {
            const randEq = EQUIPMENT_LIST[Math.floor(Math.random() * EQUIPMENT_LIST.length)];
            atkE.inventoryEquipment.push(randEq.id);
            pushLog(`【寶箱】攻下 ${tNode.name} 獲得神兵／名馬：${randEq.name}！`);
          }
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

    // Update general stamina, EXP, tasks, captures
    setGenerals((prev) =>
      prev.map((g) => {
        const bu = finalBattle.units.find((u) => u.generalId === g.id);
        let updated = { ...g };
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
          };
          // Auto level-up on EXP or task milestone
          while (updated.level < 30 && updated.exp >= updated.level * 100) {
            updated = applyLevelUp(updated);
          }
          if (
            updated.tasks.siegesWon >= 5 &&
            !updated.tasks.completedTasks.includes('siege5')
          ) {
            updated.tasks.completedTasks = [...updated.tasks.completedTasks, 'siege5'];
            updated = applyLevelUp(updated);
            pushLog(`【任務達成】${updated.name} 累計攻城 5 次，免費升 1 級！`);
          }
          if (
            updated.tasks.troopsKilled >= 10000 &&
            !updated.tasks.completedTasks.includes('kill10k')
          ) {
            updated.tasks.completedTasks = [...updated.tasks.completedTasks, 'kill10k'];
            updated = applyLevelUp(updated);
            pushLog(`【任務達成】${updated.name} 累計殲敵 10,000 兵，免費升 1 級！`);
          }
        }
        if (summary.capturedGeneralIds.includes(g.id)) {
          updated.capturedBy = atkWon ? finalBattle.attackerFaction : finalBattle.defenderFaction;
          pushLog(`【俘虜】${g.name} 戰敗被俘！`);
        }
        return updated;
      })
    );

    pushLog(
      atkWon
        ? `【戰報】${FACTION_META[finalBattle.attackerFaction].name} 攻克 ${finalBattle.targetNodeName}！（攻損 ${summary.attackerLosses}／守損 ${summary.defenderLosses}）`
        : `【戰報】${FACTION_META[finalBattle.defenderFaction].name} 成功守住 ${finalBattle.targetNodeName}！`
    );
    setBattle(null);
  };

  // ===== BATTLE ROYALE REAL-TIME LOOP =====
  useEffect(() => {
    if (!config || config.mode !== 'battle_royale' || winnerBanner) return;

    let secCounter = 0;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      secCounter += 1;

      // 1. Every 5s: Resource settlement for all factions
      if (secCounter % 5 === 0) {
        setEconomies((prev) => {
          const next = structuredClone(prev);
          const foodMult = activeEvent?.id === 'locust' ? 0.5 : 1.0;
          for (const n of nodes) {
            if (n.owner !== 'neutral' && next[n.owner]) {
              next[n.owner].gold += Math.round(n.taxGold * 0.4);
              next[n.owner].food += Math.round(n.taxFood * 0.4 * foodMult);
            }
          }
          return next;
        });
      }

      // 2. Every 10s: Garrisoned generals recover +5 stamina
      if (secCounter % 10 === 0) {
        setGenerals((prev) =>
          prev.map((g) => ({
            ...g,
            stamina: Math.min(g.maxStamina, g.stamina + 5),
          }))
        );
      }

      // 3. Shop 60s countdown
      setShopRefreshSec((s) => {
        if (s <= 1) {
          setShopSlots(rollShopSlots(generals));
          return 60;
        }
        return s - 1;
      });

      // 4. Capital hold 5m victory check
      const holdsCapital = nodes.some(
        (n) => n.isCapitalTarget && n.owner === playerFaction
      );
      if (holdsCapital) {
        setCapitalHoldSec((s) => {
          if (s + 1 >= 300 && config.brVictory === 'hold_capital_5m') {
            setWinnerBanner(`勝利！${FACTION_META[playerFaction].name} 連續守住皇城滿 5 分鐘，稱霸天下！`);
          }
          return s + 1;
        });
      } else {
        setCapitalHoldSec(0);
      }

      // 5. Check incoming attack alert 10s timeout -> auto defense AI
      setIncomingAlert((alert) => {
        if (alert && now >= alert.expiresAtMs) {
          const targetNode = nodes.find((n) => n.id === alert.nodeId);
          if (targetNode) {
            pushLog(`【自動防禦】${targetNode.name} 逾時未接管，自動防禦 AI 依預案迎戰！`);
            triggerBattle(
              targetNode,
              alert.attackerFaction,
              alert.attackerGeneralIds,
              alert.attackerUnitId,
              alert.attackerTroops,
              'yulin',
              true,
              true
            );
          }
          return null;
        }
        return alert;
      });

      // 6. Check arrived marches
      setMarches((prev) => {
        const remaining: MarchOrder[] = [];
        for (const m of prev) {
          if (now >= m.arriveTimeMs) {
            if (m.isFake) {
              pushLog(`【聲東擊西】前往 ${m.toNodeId} 的疑兵抵達後消散。`);
              continue;
            }
            const target = nodes.find((n) => n.id === m.toNodeId);
            if (!target) continue;
            if (target.owner === m.owner) {
              pushLog(`部隊抵達友城 ${target.name}。`);
            } else if (target.owner === playerFaction && m.owner !== playerFaction) {
              // Trigger 10s alert for player!
              setIncomingAlert({
                id: m.id,
                nodeId: target.id,
                nodeName: target.name,
                attackerFaction: m.owner,
                attackerGeneralIds: m.generalIds,
                attackerUnitId: m.unitId,
                attackerTroops: m.troops,
                expiresAtMs: now + 10000,
              });
              pushLog(`⚠️ 【十秒警報】${FACTION_META[m.owner].name} 軍兵臨 ${target.name}！`);
            } else if (m.owner === playerFaction) {
              triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, false);
            } else {
              triggerBattle(target, m.owner, m.generalIds, m.unitId, m.troops, m.formation, true, true);
            }
          } else {
            remaining.push(m);
          }
        }
        return remaining;
      });

      // 7. Occasional AI march in Battle Royale (every 22s)
      if (secCounter % 22 === 0 && config.fillWithAi) {
        const aiNodes = nodes.filter((n) => n.owner !== 'neutral' && n.owner !== playerFaction);
        if (aiNodes.length > 0) {
          const from = aiNodes[Math.floor(Math.random() * aiNodes.length)];
          const targets = from.neighbors
            .map((id) => nodes.find((n) => n.id === id))
            .filter((n): n is MapNode => Boolean(n && n.owner !== from.owner));
          // Respect 3-min newbie protection
          const validTargets =
            newbieProtRemainingSec > 0 ? targets.filter((t) => t.owner === 'neutral') : targets;
          if (validTargets.length > 0) {
            const to = validTargets[Math.floor(Math.random() * validTargets.length)];
            const aiGen = generals.find((g) => g.faction === from.owner && !g.capturedBy);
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
  }, [config, nodes, generals, playerFaction, winnerBanner, activeEvent, newbieProtRemainingSec]);

  if (!config || !playerEcon) {
    return <Lobby onStartGame={handleStartGame} />;
  }

  // ===== ACTIONS =====
  const consumeAp = (cost = 1): boolean => {
    if (config.mode === 'battle_royale') return true;
    if (playerEcon.actionPoints < cost) {
      pushLog('政令點不足！請結束本回合。');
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
          g.owned && (config.mode === 'battle_royale' || g.faction === playerFaction)
            ? { ...g, stamina: Math.min(g.maxStamina, g.stamina + 35), restTurns: 0 }
            : g
        )
      );
      pushLog(`【駐城休整】全軍武將恢復體力 +35。`);
    } else if (type === 'feast') {
      if (playerEcon.food < 100) {
        pushLog('糧草不足 100，無法犒賞三軍。');
        return;
      }
      setEconomies((p) => ({
        ...p,
        [playerFaction]: { ...p[playerFaction], food: p[playerFaction].food - 100 },
      }));
      setGenerals((prev) =>
        prev.map((g) =>
          g.owned && (config.mode === 'battle_royale' || g.faction === playerFaction)
            ? { ...g, stamina: Math.min(g.maxStamina, g.stamina + 25) }
            : g
        )
      );
      pushLog(`【犒賞三軍】消耗 100 糧，全軍武將體力 +25、士氣 +20。`);
    } else if (type === 'scout') {
      setNodes((prev) =>
        prev.map((n) => (n.id === selectedNode.id ? { ...n, scoutedUntilTurn: turn + 3 } : n))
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

    // Check pass blockade unless bypassPass (暗度陳倉)
    if (
      selectedNode.type === 'pass' &&
      selectedNode.owner !== playerFaction &&
      !bypassPass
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
    const troops = Math.min(available, Math.min(marchTroops, getCommandCap(gen)));
    if (troops < 200) {
      pushLog(`總兵力池中 ${UNIT_MAP[marchUnitId]?.name} 兵力不足（目前 ${available}）。請先徵兵！`);
      return;
    }

    if (!consumeAp(1)) return;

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
          bypassPass,
        },
      ]);
      pushLog(`【出征】${gen.name} 率 ${troops} ${uDef.name} 開赴 ${targetNode.name}（預計 ${sec} 秒抵達）。`);
    } else {
      // Quick mode: immediate battle if enemy/neutral
      if (targetNode.owner === playerFaction) {
        pushLog(`【調兵】${gen.name} 移駐 ${targetNode.name}。`);
      } else {
        triggerBattle(targetNode, playerFaction, [gen.id], marchUnitId, troops, marchFormation, true, false);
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

    // 2. Resource settlement & upkeep
    const hasYuxi = generals.some(
      (g) => g.owned && g.faction === playerFaction && g.equipment.book === 'yuxi'
    );
    setEconomies((prev) => {
      const next = structuredClone(prev);
      const foodMult = activeEvent?.id === 'locust' ? 0.5 : 1.0;
      const winterUpkeep = nextWeather === 'winter' ? 1.5 : 1.0;

      for (const f of ['wei', 'shu', 'wu', 'qun'] as FactionId[]) {
        const econ = next[f];
        if (!econ) continue;
        const ownedCities = nodes.filter((n) => n.owner === f);
        let gIncome = 0;
        let fIncome = 0;
        for (const c of ownedCities) {
          gIncome += c.taxGold;
          fIncome += Math.round(c.taxFood * foodMult);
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
          if (f === playerFaction) {
            pushLog('⚠️ 糧草不足！全軍武將體力 -10！');
            setGenerals((gs) =>
              gs.map((g) => (g.faction === playerFaction ? { ...g, stamina: Math.max(0, g.stamina - 10) } : g))
            );
          }
        }
        econ.actionPoints = f === playerFaction && hasYuxi ? 4 : 3;
      }
      return next;
    });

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
      playerCities.some((c) => c.isCapitalTarget)
    ) {
      setWinnerBanner(`勝利！於第 ${nextTurn} 回合成功奪下皇城！`);
    } else if (config.quickVictory === 'hold_8_turns' && nextTurn >= 8) {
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
    pushLog(`【徵兵】招募 ${amount} 名 ${uDef.name} 進入總兵力池（花費 ${cost} 金）。`);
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
      prev.map((g) => (g.id === slot.generalId ? { ...g, owned: true, faction: config.mode === 'quick' ? playerFaction : g.faction } : g))
    );
    const gName = generals.find((g) => g.id === slot.generalId)?.name || '';
    pushLog(`【聚賢閣】花費 ${price} 金招募 ${gName} 入陣！`);
  };

  const handleGachaPull = () => {
    const cost = activeEvent?.id === 'shop_sale' ? 150 : 300;
    if (playerEcon.gold < cost) return;
    const nextPity = gachaPity + 1;
    const isPity = nextPity >= 10;
    const pool = generals.filter((g) => {
      if (isPity) {
        return Math.max(g.stats.wu, g.stats.tong, g.stats.zhi, g.stats.zheng, g.stats.mei) >= 90;
      }
      return true;
    });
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
              faction: config.mode === 'quick' ? playerFaction : g.faction,
              exp: g.owned ? g.exp + 150 : g.exp,
            }
          : g
      )
    );
    pushLog(
      `【點將台】${isPity ? '★十連保底頂級名將！' : ''}抽中 ${picked.name}（武${picked.stats.wu} 統${picked.stats.tong} 智${picked.stats.zhi}）！`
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
              {newbieProtRemainingSec > 0 && (
                <span className="badge warn">免戰保護 {newbieProtRemainingSec}s</span>
              )}
              {capitalHoldSec > 0 && (
                <span className="badge warn">守皇城 {capitalHoldSec}/300s</span>
              )}
            </>
          )}
          <span className="badge">天氣：{WEATHER_INFO[weather].name}</span>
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
                  true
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
                        : selectedNode.tier === 'capital'
                        ? '名城/皇城'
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
                            出戰兵種
                            <select value={marchUnitId} onChange={(e) => setMarchUnitId(e.target.value)}>
                              {Object.entries(playerEcon.troopPool)
                                .filter(([, cnt]) => cnt > 0)
                                .map(([uid, cnt]) => (
                                  <option key={uid} value={uid}>
                                    {UNIT_MAP[uid]?.name}（庫存 {cnt}）
                                  </option>
                                ))}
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
                  const base = g.level * (config.mode === 'battle_royale' ? 100 : 150);
                  const cost = activeEvent?.id === 'shop_sale' ? Math.round(base * 0.5) : base;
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
                activeFactions={['wei', 'shu', 'wu', 'qun']}
                relations={relations}
                holdsEmperor={holdsEmperor}
                actionPoints={config.mode === 'battle_royale' ? 3 : playerEcon.actionPoints}
                onDiplomacyAction={(target, action) => {
                  const cost = action.startsWith('edict_') ? 2 : 1;
                  if (!consumeAp(cost)) return;
                  if (action === 'truce' || action === 'edict_truce') {
                    setRelations((prev) => [
                      ...prev.filter((r) => !(r.factionA === playerFaction && r.factionB === target)),
                      { factionA: playerFaction, factionB: target, status: 'truce', untilTurn: turn + 3 },
                    ]);
                    pushLog(`【外交】與 ${FACTION_META[target].name} 達成 3 回合停戰！`);
                  } else if (action === 'ally') {
                    setRelations((prev) => [
                      ...prev.filter((r) => !(r.factionA === playerFaction && r.factionB === target)),
                      { factionA: playerFaction, factionB: target, status: 'ally', untilTurn: turn + 5 },
                    ]);
                    pushLog(`【同盟】與 ${FACTION_META[target].name} 締結 5 回合同盟！`);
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
                      攻城 {g.tasks.siegesWon}/5｜單挑勝 {g.tasks.duelsWon}/3｜計謀命中 {g.tasks.stratagemsHit}/10｜殲敵 {g.tasks.troopsKilled}/10,000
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
