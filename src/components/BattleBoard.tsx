import React, { useEffect, useMemo, useState } from 'react';
import { WEATHER_INFO } from '../data/equipment';
import { getGeneralDeed } from '../data/deeds';
import { FORMATION_COUNTERS, formationMatchup } from '../data/formations';
import { GENERAL_SEEDS } from '../data/generals';
import { FACTION_META } from '../data/maps';
import { STRATAGEM_MAP } from '../data/stratagems';
import { FORMATIONS, TERRAIN_INFO, UNIT_MAP } from '../data/units';
import { formatTroops, formatTroopsWithUnit } from '../utils/format';
import { GeneralAvatar } from './GeneralAvatar';
import { StandeeFigure } from './StandeeFigure';
import { duelHints, battleObjectiveText } from '../utils/round16';
import { BATTLE_ITEMS } from '../data/round16';
import { HowToPlayModal } from './HowToPlayModal';
import {
  attackBattleUnit,
  combinedAttackAvailability,
  COMBINED_ATTACK_RULES,
  executeCombinedAttack,
  previewCombinedAttack,
  type CombinedAttackMode,
  attackGateOrWall,
  castBattleStratagem,
  closeDuelModal,
  endBattleSideTurn,
  moveBattleUnit,
  resolveDuelRound,
  resolveFullAutoBattle,
  sallyOutUnit,
  startBattleDuel,
  switchUnitFormation,
  executeTactic, previewTactic, tacticForUnit, forcedMarch, switchUnitType,
  buildFortification, fortificationBuildError, repairFortification, deployFireShip, detonateFireShip, previewDamage, useBattleItem, restBattleUnit,
} from '../engine/battleEngine';
import { fortificationPlacementRule } from '../utils/round17';
import {
  calculateStratagemChance,
  getEffectiveStats,
  getReachableTiles,
  getUnitAttackRange,
  manhattan,
} from '../engine/combat';
import { BattleState, DuelMove, FormationId, FortificationKind } from '../types/game';
import { FORTIFICATIONS, FORT_MAP } from '../data/round14';
import { playSound } from '../utils/sound';
import { SIEGE_ENGINES, SHIP_TYPES } from '../data/round11';
import { siegeEngineDamage, fireShipDamage, navalWindModifier } from '../utils/round11';
import { loadUiSettings, saveUiSettings, applyUiSettings, type UiSettings } from '../utils/uiSettings';
import { battleConditionMods, loadProfile, QUICK_CHAT_PHRASES, quoteFor, saveProfile, vibrateDevice } from '../utils/round19';
import { sendRoomChat } from '../utils/firebaseOnline';

interface BattleBoardProps {
  battle: BattleState;
  onUpdateBattle: (next: BattleState) => void;
  onFinishBattle: (finalState: BattleState) => void;
  onInstantSave?: () => void; // 第十六輪戰鬥中即時存檔
  onInstantLoad?: () => void;
  onExitToLobby?: () => void;
}

// 武將種子對照（頭像要勢力＋主屬性；民兵隊沒有種子就用預設）
const GENERAL_SEED_MAP: Record<string, (typeof GENERAL_SEEDS)[number]> = Object.fromEntries(
  GENERAL_SEEDS.map((s) => [s.id, s])
);

// 第五輪：真樹——本地 SVG 樹木，一格 2–3 棵、大小錯落像森林。
// 位置與大小由座標雜湊決定，同一格每次看都一樣（固定大小，不亂跳）。
function ForestTrees({ x, y }: { x: number; y: number }) {
  const seed = (x * 7 + y * 13) % 3;
  const trees = [
    { cx: 10, cy: 22, s: 1 },
    { cx: 22, cy: 18, s: 0.8 },
    { cx: 16, cy: 28, s: 0.65 },
  ].slice(0, 2 + (seed % 2));
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" className="tile-trees" aria-label="樹林">
      {trees.map((t, i) => (
        <g key={i} transform={`translate(${t.cx - 6 * t.s}, ${t.cy - 14 * t.s}) scale(${t.s})`}>
          <rect x="5" y="12" width="2.5" height="6" fill="#5b3a1e" />
          <polygon points="6,0 0,12 12,12" fill="#2f7a33" />
          <polygon points="6,4 2,12 10,12" fill="#3a9a3f" />
        </g>
      ))}
    </svg>
  );
}

function MountainPeaks() {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" className="tile-trees" aria-label="山地">
      <polygon points="4,28 12,10 20,28" fill="#8a7a5f" />
      <polygon points="12,10 15,16 10,16" fill="#f5f5f5" />
      <polygon points="16,28 24,14 30,28" fill="#6b5d45" />
    </svg>
  );
}

function WaterWaves() {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" className="tile-trees" aria-label="水域">
      <path d="M4 14 Q9 10 14 14 T24 14 T32 14" fill="none" stroke="#7dd3fc" strokeWidth="2.5" />
      <path d="M4 22 Q9 18 14 22 T24 22 T32 22" fill="none" stroke="#38bdf8" strokeWidth="2.5" />
    </svg>
  );
}

// 第五輪：城牆格——按城門／城牆血量分三態，破了就是破了，不再永遠完好。
// intact 完好：城垛＋拱門；damaged 受損：裂痕；breached 已破：缺口＋碎石。
function WallTile({ state }: { state: 'intact' | 'damaged' | 'breached' }) {
  if (state === 'breached') {
    return (
      <svg width="34" height="34" viewBox="0 0 34 34" className="tile-trees" aria-label="城牆已破">
        <rect x="2" y="24" width="30" height="8" fill="#5b4a38" />
        <polygon points="4,24 8,16 12,24" fill="#6b5d45" />
        <polygon points="20,24 25,18 30,24" fill="#6b5d45" />
        <text x="17" y="14" textAnchor="middle" fontSize="10" fill="#fca5a5" fontWeight="bold">破</text>
      </svg>
    );
  }
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" className="tile-trees" aria-label={state === 'damaged' ? '城牆受損' : '城牆'}>
      <rect x="2" y="12" width="30" height="20" fill="#7a6a55" />
      <rect x="2" y="8" width="6" height="6" fill="#8a7a5f" />
      <rect x="14" y="8" width="6" height="6" fill="#8a7a5f" />
      <rect x="26" y="8" width="6" height="6" fill="#8a7a5f" />
      <path d="M14 18 Q17 24 14 30" fill="none" stroke="#3f2d20" strokeWidth="2" />
      {state === 'damaged' && (
        <>
          <path d="M8 14 L12 20 L9 26" fill="none" stroke="#3f2d20" strokeWidth="1.8" />
          <path d="M24 14 L21 22" fill="none" stroke="#3f2d20" strokeWidth="1.8" />
        </>
      )}
    </svg>
  );
}

export const BattleBoard: React.FC<BattleBoardProps> = ({
  battle,
  onUpdateBattle,
  onFinishBattle,
  onInstantSave,
  onInstantLoad,
  onExitToLobby,
}) => {
  // 第八輪：玩家方——攻方由 AI 操作時玩家是守方，反之玩家是攻方。
  // 所有選取／下令都必須同時符合「玩家方＋行動方」，敵軍不可選、不可下令。
  const playerSide: 'attacker' | 'defender' = battle.quickPlay ? battle.quickPlay.playerSide : battle.twoPlayerLocal ? battle.activeSide : battle.isAutoAttacker ? 'defender' : 'attacker'; // 第十八輪快速遊玩固定我方（連線客人是守方）；第十四輪雙人同機行動方就是操作方
  const isPlayerTurn = battle.activeSide === playerSide;
  const pickPlayerUnit = (b: BattleState) =>
    b.units.find((u) => u.id === b.selectedUnitId && u.side === playerSide && u.troops > 0)?.id ||
    b.units.find((u) => u.side === playerSide && u.troops > 0)?.id ||
    null;
  const [selectedId, setSelectedId] = useState<string | null>(() => pickPlayerUnit(battle));
  const [castingStratagemId, setCastingStratagemId] = useState<string | null>(null);
  // 操作提示：點到射程外／行動已用完／計謀目標無效時顯示原因，不再靜默無反應
  const [hint, setHint] = useState<string | null>(null);
  // 第十輪：全體／部分攻擊預覽、怎麼玩、合擊動畫閃爍
  const [combinedMode, setCombinedMode] = useState<CombinedAttackMode | null>(null);
  const [partialPickIds, setPartialPickIds] = useState<string[]>([]);
  const [showHowTo, setShowHowTo] = useState(false);
  const [combinedFlash, setCombinedFlash] = useState(false);
  const [tacticTargeting, setTacticTargeting] = useState(false);
  const [fortKind, setFortKind] = useState<FortificationKind | null>(null);
  const [fireShipTargeting, setFireShipTargeting] = useState(false);
  const [moveMenuUnitId, setMoveMenuUnitId] = useState<string | null>(null); // 第十六輪移動後選單
  const [facingByUnit, setFacingByUnit] = useState<Record<string, 'left' | 'right'>>({});
  const [focusUnitId, setFocusUnitId] = useState<string | null>(null);
  const [uiSettings, setUiSettings] = useState<UiSettings>(() => loadUiSettings()); // 第十一輪戰鬥速度/跳過動畫/自動
  const lastLog = battle.logs[battle.logs.length - 1] ?? '';
  const fxClass = uiSettings.skipAnimations ? '' : /全體攻擊|部分攻擊|合擊/.test(lastLog) ? 'fx-combined' : /城門.*破|城牆.*破|攻破|地道|雲梯/.test(lastLog) ? 'fx-breach' : /火攻|火燒營|火焰|引爆/.test(lastLog) ? 'fx-fire' : /落石|投石|巨石/.test(lastLog) ? 'fx-rock' : /箭雨|亂射|齊射|萬箭/.test(lastLog) ? 'fx-arrows' : /計謀|水攻|伏兵/.test(lastLog) ? 'fx-stratagem' : '';
  const fxIcon = fxClass === 'fx-fire' ? '🔥' : fxClass === 'fx-rock' ? '🪨' : fxClass === 'fx-arrows' ? '🏹' : fxClass === 'fx-breach' ? '💥' : '';
  const siegeEngine = SIEGE_ENGINES.find((e) => e.id === battle.siegeEngineId);
  const shipType = SHIP_TYPES.find((s) => s.id === battle.shipTypeId);
  const fireSiegeEngine = () => {
    if (!siegeEngine || battle.siegeEngineUsed || battle.finished) return;
    const troops = battle.units.filter((u) => u.side === playerSide).reduce((s, u) => s + u.troops, 0);
    const dmg = siegeEngineDamage(siegeEngine.id, troops);
    onUpdateBattle({ ...battle, siegeEngineUsed: true, gateHp: Math.max(0, battle.gateHp - dmg.gate), wallHp: Math.max(0, battle.wallHp - dmg.wall), logs: [...battle.logs, `【攻城器械】${siegeEngine.name}施放：城門 -${dmg.gate}、城牆 -${dmg.wall}${battle.gateHp - dmg.gate <= 0 ? '，城門攻破！' : ''}`] });
  };
  const launchFireShip = () => {
    if (battle.fireShipUsed || battle.finished) return;
    const enemy = [...battle.units].filter((u) => u.side !== playerSide && u.troops > 0).sort((a, b) => b.troops - a.troops)[0];
    if (!enemy) return;
    const troops = battle.units.filter((u) => u.side === playerSide).reduce((s, u) => s + u.troops, 0);
    const windMod = navalWindModifier(battle.shipTypeId ?? 'huochuan', battle.windDirection ?? 'calm', 'east');
    const windKind = (battle.windDirection ?? 'calm') === 'calm' ? 'calm' as const : battle.windDirection === 'east' ? 'tailwind' as const : 'headwind' as const;
    const dmg = Math.min(enemy.troops, fireShipDamage({ troops, chained: shipType?.id === 'lianhuan', wind: windKind }));
    onUpdateBattle({ ...battle, fireShipUsed: true, units: battle.units.map((u) => u.id === enemy.id ? { ...u, troops: Math.max(0, u.troops - dmg), morale: Math.max(0, u.morale - 15) } : u), logs: [...battle.logs, `【火船】火船衝向${enemy.generalName}，造成 ${dmg} 傷、士氣 -15（${windMod.desc}）。`] });
  };

  // 新戰鬥開始時重選部隊（舊 selectedId 可能指向上一場的部隊）
  useEffect(() => { if (battle.twoPlayerLocal) setSelectedId(battle.units.find((u) => u.side === battle.activeSide && u.troops > 0)?.id || null); }, [battle.activeSide, battle.twoPlayerLocal]);
  useEffect(() => {
    setSelectedId(pickPlayerUnit(battle));
    setCastingStratagemId(null);
    setCombinedMode(null);
    setPartialPickIds([]);
  }, [battle.id]);

  // 第十九輪震動：我方部隊受損戰報出現時震一下（可在中心關閉）
  useEffect(() => {
    if (/損失|造成 .* 傷/.test(lastLog) && loadProfile().vibration) vibrateDevice(45);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastLog]);
  const selectedUnit = useMemo(
    () => battle.units.find((u) => u.id === selectedId && u.side === playerSide && u.troops > 0) || null,
    [battle.units, selectedId]
  );

  const reachable = useMemo(() => {
    if (!selectedUnit || selectedUnit.moved || selectedUnit.side !== battle.activeSide || selectedUnit.side !== playerSide) {
      return new Set<string>();
    }
    return getReachableTiles(battle, selectedUnit);
  }, [battle, selectedUnit]);

  const attackRange = useMemo(() => {
    if (!selectedUnit) return { min: 1, max: 1 };
    return getUnitAttackRange(selectedUnit, battle.terrain[selectedUnit.y][selectedUnit.x]);
  }, [battle.terrain, selectedUnit]);

  // 伏兵只對所屬方（玩家方）可見，不依回合行動方（playerSide 見元件開頭）

  const wallCol = battle.gridSize - 4;
  const canHitGate =
    battle.isSiege &&
    battle.gateHp > 0 &&
    selectedUnit &&
    selectedUnit.side === 'attacker' &&
    selectedUnit.side === playerSide &&
    selectedUnit.side === battle.activeSide &&
    !selectedUnit.acted &&
    Math.abs(wallCol - selectedUnit.x) >= attackRange.min &&
    Math.abs(wallCol - selectedUnit.x) <= attackRange.max;

  const handleTileClick = (x: number, y: number) => {
    if (battle.finished || battle.duel) return;
    const occupant = battle.units.find(
      (u) => u.troops > 0 && u.x === x && u.y === y && (!u.status.hidden || u.side === playerSide)
    );

    if (tacticTargeting && selectedUnit && occupant) {
      const next = executeTactic(battle, selectedUnit.id, occupant.id);
      if (next !== battle) { playSound('battle'); onUpdateBattle(next); setHint(null); }
      else setHint('戰法目標不對或超出射程：攻擊戰法點敵軍，糧草接濟點友軍。');
      setTacticTargeting(false); return;
    }
    if (fortKind && selectedUnit) {
      // 第十七輪：失敗給具體原因並保留工事選取，玩家可直接重點一格，
      // 不再取消選取又沒提示（移動後選單未取消時建工事失敗無提示的修復）。
      const error = fortificationBuildError(battle, selectedUnit.id, fortKind, x, y);
      if (error) {
        playSound('error');
        setHint(`建【${FORT_MAP[fortKind].name}】失敗：${error} 工事還選著，請再點一格，或按建工事按鈕取消。`);
        return;
      }
      playSound('click');
      onUpdateBattle(buildFortification(battle, selectedUnit.id, fortKind, x, y));
      setHint(null);
      setFortKind(null);
      setMoveMenuUnitId(null);
      return;
    }
    if (fireShipTargeting && selectedUnit) {
      const next = deployFireShip(battle, selectedUnit.id, x, y);
      if (next !== battle) { playSound('battle'); onUpdateBattle(next); setHint(null); }
      else setHint('火船要投放在相鄰水域空格。');
      setFireShipTargeting(false); return;
    }
    // If casting a targeted stratagem
    if (castingStratagemId && selectedUnit) {
      const sDef = STRATAGEM_MAP[castingStratagemId];
      if (occupant && sDef) {
        const isFriendlySkill = castingStratagemId === 'reverse_host';
        const dist = manhattan(selectedUnit.x, selectedUnit.y, occupant.x, occupant.y);
        const rightSide = isFriendlySkill
          ? occupant.side === selectedUnit.side && occupant.id !== selectedUnit.id
          : occupant.side !== selectedUnit.side;
        if (rightSide && dist <= sDef.range) {
          onUpdateBattle(castBattleStratagem(battle, selectedUnit.id, castingStratagemId, occupant.id));
          setCastingStratagemId(null);
          setHint(null);
          return;
        }
        // 目標無效要給理由，不再靜默取消（挑釁點錯目標、超出射程都曾被誤認為按鈕壞了）
        setHint(
          !rightSide
            ? `「${sDef.name}」需指定${isFriendlySkill ? '友軍殘部' : '敵軍'}，點到的是${occupant.side === selectedUnit.side ? '友軍' : '敵軍'}。`
            : `「${sDef.name}」目標超出射程（距離 ${dist} 格，射程 ${sDef.range} 格）。`
        );
      } else {
        setHint('已取消施放，請重新點選計謀。');
      }
      setCastingStratagemId(null);
      return;
    }

    // Select own unit（第八輪：只能選玩家方單位，點敵軍只會提示、不能操控敵軍）
    if (occupant && occupant.side !== playerSide && !castingStratagemId) {
      if (!selectedUnit || selectedUnit.acted || !isPlayerTurn) {
        setHint(`那是敵軍 ${occupant.generalName}，不能下令給敵軍；請選我方部隊。`);
        return;
      }
      // 我方單位已選且在射程判定走下方攻擊分支
    }
    if (occupant && occupant.side === playerSide) {
      setSelectedId(occupant.id);
      setHint(null);
      return;
    }

    // Attack enemy unit
    if (occupant && selectedUnit && selectedUnit.side === playerSide && selectedUnit.side === battle.activeSide && occupant.side !== selectedUnit.side) {
      if (selectedUnit.acted) {
        setHint('本回合行動已用完，請按「結束本回合」。');
        return;
      }
      const dist = manhattan(selectedUnit.x, selectedUnit.y, occupant.x, occupant.y);
      if (dist >= attackRange.min && dist <= attackRange.max) {
        playSound('battle'); onUpdateBattle(attackBattleUnit(battle, selectedUnit.id, occupant.id));
        setHint(null);
        return;
      }
      setHint(
        `目標超出射程：${occupant.generalName} 距離 ${dist} 格，${selectedUnit.generalName}（${UNIT_MAP[selectedUnit.unitId]?.name}）射程 ${attackRange.min}-${attackRange.max} 格，請先移動靠近。`
      );
      return;
    }

    // Move selected unit
    if (!occupant && selectedUnit && !selectedUnit.moved && reachable.has(`${x},${y}`)) {
      playSound('march');
      setFacingByUnit((prev) => ({ ...prev, [selectedUnit.id]: x >= selectedUnit.x ? 'right' : 'left' }));
      onUpdateBattle(moveBattleUnit(battle, selectedUnit.id, x, y));
      setMoveMenuUnitId(selectedUnit.id);
      setHint('移動完成：選攻擊／策略／道具／休息，或取消用右側指令。');
    } else if (!occupant && selectedUnit && selectedUnit.acted) {
      setHint('本回合行動已用完，請按「結束本回合」。');
    } else if (!occupant && selectedUnit && !selectedUnit.moved) {
      setHint('該格超出移動範圍，請點選亮起的格子。');
    }
  };

  const handleCastStratagemClick = (stratId: string) => {
    if (!selectedUnit || selectedUnit.acted || selectedUnit.side !== playerSide || selectedUnit.side !== battle.activeSide) return;
    const sDef = STRATAGEM_MAP[stratId];
    if (!sDef) return;
    if (sDef.range === 0 || sDef.range === 99 || stratId === 'siege_starve' || stratId === 'tunnel') {
      onUpdateBattle(castBattleStratagem(battle, selectedUnit.id, stratId));
      setCastingStratagemId(null);
    } else {
      setCastingStratagemId(castingStratagemId === stratId ? null : stratId);
    }
  };

  const handleCloseDuel = () => {
    // 單挑勝已由引擎在 resolveDuelRound 結算時記入 duelWinsByGeneral，
    // 戰後由 App 寫入任務；此處只關窗，不再另行回報（舊寫法先點「確認戰果」就漏計）
    onUpdateBattle(closeDuelModal(battle));
  };

  const adjacentEnemy =
    selectedUnit && !selectedUnit.acted && selectedUnit.side === playerSide && selectedUnit.side === battle.activeSide
      ? battle.units.find(
          (u) =>
            u.side !== selectedUnit.side &&
            u.troops > 0 &&
            manhattan(u.x, u.y, selectedUnit.x, selectedUnit.y) === 1
        )
      : null;

  // 第六輪：陣剋對照的參考敵軍——優先看鄰接敵軍，否則看離我最近的存活敵軍
  const matchupEnemy = useMemo(() => {
    if (!selectedUnit) return null;
    const enemies = battle.units.filter((u) => u.side !== selectedUnit.side && u.troops > 0);
    if (enemies.length === 0) return null;
    return (
      adjacentEnemy ??
      [...enemies].sort(
        (a, b) =>
          manhattan(a.x, a.y, selectedUnit.x, selectedUnit.y) -
          manhattan(b.x, b.y, selectedUnit.x, selectedUnit.y)
      )[0]
    );
  }, [battle.units, selectedUnit, adjacentEnemy]);

  // 第十輪合擊預覽：全體／部分共用同一份判定（人物＋陣容 vs 敵方防禦）
  const allPreview = previewCombinedAttack(battle, playerSide, 'all');
  const partialPreview = previewCombinedAttack(battle, playerSide, 'partial', partialPickIds);
  // 第十一輪小修：部分攻擊按鈕與全體一致——不能用直接停用並寫原因，
  // 不再看起來能點、進預覽才被擋（本回合已用過／無人可參戰／人數不足）。
  const allAvail = combinedAttackAvailability(battle, playerSide, 'all');
  const partialAvail = combinedAttackAvailability(battle, playerSide, 'partial');
  const combinedPreview =
    combinedMode === 'all' ? allPreview : combinedMode === 'partial' ? partialPreview : null;
  const openCombined = (mode: CombinedAttackMode) => {
    if (mode === 'partial' && partialPickIds.length === 0) {
      // 預設勾攻擊點最高 2 位，玩家可再改勾選
      const eligible = battle.units.filter(
        (u) => u.side === playerSide && u.troops > 0 && !u.acted && u.status.confusedTurns <= 0
      );
      setPartialPickIds(
        [...eligible]
          .sort((a, b) => b.troops * (b.stats.wu + b.stats.tong) - a.troops * (a.stats.wu + a.stats.tong))
          .slice(0, 2)
          .map((u) => u.id)
      );
    }
    setCombinedMode(mode);
  };
  const confirmCombined = () => {
    if (!combinedMode || !combinedPreview?.canUse) return;
    const next = executeCombinedAttack(
      battle,
      playerSide,
      combinedMode,
      combinedMode === 'partial' ? partialPickIds : undefined
    );
    setCombinedMode(null);
    setCombinedFlash(true);
    window.setTimeout(() => setCombinedFlash(false), 900);
    setHint(
      `${COMBINED_ATTACK_RULES[combinedMode].name}完成：預估造成 ${combinedPreview.estimatedTotalDamage} 傷、敵軍反擊 ${combinedPreview.estimatedCounterDamage} 傷，詳情看戰報。參戰武將本回合已行動${combinedMode === 'partial' ? '，未參戰的還能行動' : ''}。`
    );
    onUpdateBattle(next);
  };

  const bgUrl = battle.isSiege ? './bg/battle-siege-bg.jpg' : './bg/battle-field-bg.jpg';

  // 第五輪：城牆狀態（完好／受損／已破）——城門城牆血量一半以下算受損，兩者都歸零算已破
  const wallState: 'intact' | 'damaged' | 'breached' =
    battle.isSiege && battle.gateHp <= 0 && battle.wallHp <= 0
      ? 'breached'
      : battle.isSiege && (battle.gateHp < battle.maxGateHp || battle.wallHp < battle.maxWallHp)
        ? 'damaged'
        : 'intact';
  const wallStateName = wallState === 'breached' ? '已破' : wallState === 'damaged' ? '受損' : '完好';

  // 第五輪：出城迎擊——守方單位在城牆後、還沒行動、本回合由玩家操作時可衝出城門
  const canSally =
    battle.isSiege &&
    selectedUnit !== null &&
    selectedUnit.side === 'defender' &&
    selectedUnit.side === playerSide &&
    selectedUnit.side === battle.activeSide &&
    !selectedUnit.moved &&
    !selectedUnit.acted &&
    !battle.isAutoDefender &&
    selectedUnit.x >= wallCol;

  return (
    <div
      className="battle-overlay"
      style={{
        backgroundImage: `linear-gradient(rgba(14, 10, 7, 0.52), rgba(14, 10, 7, 0.72)), url(${bgUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <div className={`battle-modal ${fxClass}`}>
        {/* Top Header */}
        <div className="battle-header">
          <div>
            <h2>
              戰場：{battle.targetNodeName}（{battle.gridSize}×{battle.gridSize}{' '}
              {battle.isSiege ? '攻城戰' : '野戰'}）
            </h2>
            <div className="battle-meta">
              <span>第 {battle.turn} 回合</span>
              <span>行動方：{battle.activeSide === 'attacker' ? '攻方' : '守方'}{battle.quickPlay ? (isPlayerTurn ? '（輪到你）' : battle.quickPlay.onlineRoomCode ? '（等對手下令）' : '（AI 回合）') : battle.twoPlayerLocal ? (battle.activeSide === 'attacker' ? '（1P 操作）' : '（2P 操作）') : ''}</span><span>TP 本場賺取：攻 {battle.tpEarned?.attacker || 0}／守 {battle.tpEarned?.defender || 0}</span>{battle.hasPort && <span>⚓ 港口：糧道暢通回兵回氣</span>}
              <span>
                {battle.night ? '🌙 夜戰｜' : ''}天氣：{WEATHER_INFO[battle.weather].name}（{battleConditionMods(battle.weather, battle.night).desc}）
              </span>
              {battle.isSiege && (
                <span>
                  城門 HP：{battle.gateHp}/{battle.maxGateHp}｜城牆 HP：{battle.wallHp}/
                  {battle.maxWallHp}
                </span>
              )}
              {battle.isNaval && <span className="badge highlight">水戰｜風向：{battle.windDirection === 'east' ? '東風（向東順風）' : battle.windDirection === 'west' ? '西風（向西順風）' : '無風'}｜水軍水上優勢、火船加傷</span>}
              {(battle.encirclementSides ?? 1) >= 2 && (
                <span className="badge highlight">
                  ⚔ 圍攻 {battle.encirclementSides} 面：攻方傷害 ×
                  {(battle.encirclementMult ?? 1).toFixed(1)}，守軍士氣 -
                  {5 * ((battle.encirclementSides ?? 1) - 1)}
                  {(battle.encirclementSides ?? 1) >= 3 ? '、無路可退' : ''}
                </span>
              )}
            </div>
          </div>
          <div className="battle-objective" role="note">
            🏆 {battleObjectiveText(battle).victory}｜{battleObjectiveText(battle).defeat}
          </div>
          {selectedUnit && (
            <div className="battle-quote">💬 {selectedUnit.generalName}：「{quoteFor(selectedUnit.generalId, selectedUnit.generalName, () => 0)}」</div>
          )}
          {fxIcon && !uiSettings.skipAnimations && <div className={`battle-fx-overlay ${fxClass}`} aria-hidden="true">{fxIcon}{fxIcon}{fxIcon}</div>}
          <div className="battle-header-actions">
            {onExitToLobby && <button className="btn-secondary battle-exit-lobby" onClick={onExitToLobby} title="離開本場回大廳（本場不結算）">🏠 返回大廳</button>}
            {onInstantSave && <button className="btn-secondary" onClick={onInstantSave} title="戰鬥中隨時存到存檔1，讀回同一戰場">💾 即時存檔</button>}
            {onInstantLoad && <button className="btn-secondary" onClick={onInstantLoad} title="讀取存檔1（戰場狀態一起讀回）">📂 即時讀檔</button>}
            <button className="btn-secondary" onClick={() => setShowHowTo(true)}>
              ❓ 怎麼玩
            </button>
            {!battle.finished && (
              <>
                <button
                  className="btn-danger"
                  disabled={!allAvail.canOpen}
                  title={allAvail.canOpen ? '全部可參戰武將一起攻擊，先看預覽' : allAvail.reasons.join('；')}
                  onClick={() => openCombined('all')}
                >
                  ⚔ 全體攻擊{allAvail.shortReason ? `（${allAvail.shortReason}）` : ''}
                </button>
                <button
                  className="btn-warning"
                  disabled={!partialAvail.canOpen}
                  title={partialAvail.canOpen ? '勾選一部分武將一起攻擊，先看預覽' : partialAvail.reasons.join('；')}
                  onClick={() => openCombined('partial')}
                >
                  ⚔ 部分攻擊{partialAvail.shortReason ? `（${partialAvail.shortReason}）` : ''}
                </button>
                {siegeEngine && (
                  <button className="btn-warning" disabled={battle.siegeEngineUsed} onClick={fireSiegeEngine} title={siegeEngine.desc}>
                    🏰 {siegeEngine.name}{battle.siegeEngineUsed ? '（已施放）' : '施放'}
                  </button>
                )}
                {battle.isNaval && (
                  <button className="btn-warning" disabled={battle.fireShipUsed} onClick={launchFireShip} title="火船衝撞敵軍，順風與連環船加傷">
                    🔥 火船{shipType ? `（${shipType.name}）` : ''}{battle.fireShipUsed ? '（已施放）' : ''}
                  </button>
                )}
                <label>速度
                  <select aria-label="戰鬥速度" value={uiSettings.battleSpeed} onChange={(e) => setUiSettings(applyUiSettings(saveUiSettings({ ...uiSettings, battleSpeed: Number(e.target.value) as UiSettings['battleSpeed'] })))}>
                    <option value={1}>正常</option><option value={2}>快2倍</option><option value={4}>快4倍</option>
                  </select>
                </label>
                <label><input type="checkbox" checked={uiSettings.skipAnimations} onChange={(e) => setUiSettings(applyUiSettings(saveUiSettings({ ...uiSettings, skipAnimations: e.target.checked })))} />跳過動畫</label>
                <button
                  className="btn-secondary"
                  disabled={Boolean(battle.quickPlay?.onlineRoomCode) || !isPlayerTurn}
                  title={battle.quickPlay?.onlineRoomCode ? '連線對戰不能自動結算，請自己下令' : undefined}
                  onClick={() => onUpdateBattle(resolveFullAutoBattle(battle))}
                >
                  {uiSettings.autoBattle === 'auto' ? '電腦幫我打（自動結算）' : '一鍵自動結算'}
                </button>
                <button
                  className="btn-primary"
                  disabled={!isPlayerTurn}
                  title={isPlayerTurn ? undefined : '現在是敵軍回合，不能下令'}
                  onClick={() => onUpdateBattle(endBattleSideTurn(battle))}
                >
                  {isPlayerTurn ? '結束本回合' : '敵軍回合中…'}
                </button>
              </>
            )}
            {battle.finished && (
              <button className="btn-primary" onClick={() => onFinishBattle(battle)}>
                {battle.quickPlay ? '確認戰果，結算送分回大廳' : '確認戰果並返回大地圖'}
              </button>
            )}
          </div>
        </div>

        {/* 第九輪：戰果視窗——自動結算／手動打完都先顯示勝負與損失，按確認才結算回大地圖。
            大亂鬥舊版自動結算後戰鬥直接消失、無戰果無戰報，現在結算前一定看得到這張。 */}
        <div className="battle-toast" role="status" aria-live="polite">{hint ? `💡 ${hint}` : lastLog || '選我方部隊移動或攻擊。'}</div>
        {battle.finished && (
          <div className="battle-result-banner" role="alert">
            <strong>
              {battle.winner === 'draw'
                ? '🤝 平手，雙方同歸於盡'
                : battle.winner === 'attacker'
                  ? `🏆 攻方獲勝，攻克 ${battle.targetNodeName}！`
                  : `🛡 守方獲勝，守住 ${battle.targetNodeName}！`}
            </strong>
            <span>
              攻方損失 {formatTroopsWithUnit(battle.summary?.attackerLosses ?? 0)}｜守方損失{' '}
              {formatTroopsWithUnit(battle.summary?.defenderLosses ?? 0)}
              {(battle.summary?.capturedGeneralIds?.length ?? 0) > 0
                ? `｜俘虜 ${battle.summary!.capturedGeneralIds
                    .map((gid) => GENERAL_SEED_MAP[gid]?.name ?? gid)
                    .join('、')}`
                : ''}
              {battle.winner === 'attacker' && (battle.summary?.goldLooted ?? 0) > 0
                ? `｜繳獲 ${battle.summary!.goldLooted} 金`
                : ''}
            </span>
            <span className="hint-text">{battle.quickPlay ? '按確認後結算快速對戰分數，送本機與全玩家排行榜（後台未設定會誠實顯示），回大廳。' : '按「確認戰果並返回大地圖」後，城池歸屬、武將位置、戰報與戰績才會正式結算。'}</span>
          </div>
        )}

        <div className="battle-body">
          {/* Square Grid */}
          <div
            className="grid-panel"
            style={{
              backgroundImage: `linear-gradient(rgba(16, 12, 8, 0.32), rgba(16, 12, 8, 0.48)), url(${bgUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            <div
              className="square-grid"
              style={{
                gridTemplateColumns: `repeat(${battle.gridSize}, 1fr)`,
              }}
            >
              {battle.terrain.map((row, y) =>
                row.map((t, x) => {
                  const unit = battle.units.find(
                    (u) => u.troops > 0 && u.x === x && u.y === y && (!u.status.hidden || u.side === playerSide)
                  );
                  const isReach = reachable.has(`${x},${y}`);
                  const isSelected = unit && unit.id === selectedUnit?.id;
                  const inAtkRange =
                    selectedUnit &&
                    !selectedUnit.acted &&
                    unit &&
                    unit.side !== selectedUnit.side &&
                    manhattan(selectedUnit.x, selectedUnit.y, x, y) >= attackRange.min &&
                    manhattan(selectedUnit.x, selectedUnit.y, x, y) <= attackRange.max;
                  const inStratRange =
                    castingStratagemId &&
                    selectedUnit &&
                    unit &&
                    manhattan(selectedUnit.x, selectedUnit.y, x, y) <=
                      (STRATAGEM_MAP[castingStratagemId]?.range || 0);

                  const elev = battle.elevation?.[y]?.[x] ?? 0; // 第五輪：該格高度 0 低／1 平／2 高

                  return (
                    <div
                      key={`${x}-${y}`}
                      data-unit-id={unit?.id}
                      className={`grid-tile terrain-${t} ${unit && unit.id === focusUnitId ? 'tile-focus' : ''} ${isReach ? 'tile-reach' : ''} ${
                        inAtkRange ? 'tile-attackable' : ''
                      } ${inStratRange ? 'tile-strat' : ''} ${isSelected ? 'tile-selected' : ''}`}
                      onClick={() => handleTileClick(x, y)}
                      title={`(${x},${y}) ${TERRAIN_INFO[t].name}: ${TERRAIN_INFO[t].desc}`}
                    >
                      {/* 第五輪：地形用本地 SVG 畫（真樹／山峰／水波／城牆），不用 emoji */}
                      {!unit && t === 'forest' && <ForestTrees x={x} y={y} />}
                      {!unit && t === 'mountain' && <MountainPeaks />}
                      {!unit && t === 'water' && <WaterWaves />}
                      {!unit && t === 'wall' && <WallTile state={wallState} />}
                      <span className="tile-terrain-tag">
                        {t === 'plain' ? '' : TERRAIN_INFO[t].name.slice(0, 1)}
                      </span>
                      {/* 第五輪：高低標示——高地 ▲、低地 ▽，一眼看出誰站得高 */}
                      {elev === 2 && <span className="tile-elev">▲高</span>}
                      {elev === 0 && t !== 'water' && <span className="tile-elev">▽低</span>}
                      {(() => { const fort = (battle.fortifications || []).find((f) => f.hp > 0 && f.x === x && f.y === y); const fire = (battle.fireTiles || []).some((f) => f.x === x && f.y === y); const ship = (battle.fireShips || []).find((f) => f.x === x && f.y === y); return (<>
                        {fire && <span className="tile-fire" title="火焰地形">🔥</span>}
                        {fort && <span className="tile-fort" title={`${FORT_MAP[fort.kind].name} 耐久 ${fort.hp}/${fort.maxHp}：${FORT_MAP[fort.kind].desc}`}>{FORT_MAP[fort.kind].icon}{fort.hp}</span>}
                        {ship && <span className="tile-fort" title="火船：可引爆">火船</span>}
                      </>); })()}
                      {unit && (
                        <div
                          className={`unit-token side-${unit.side} ${unit.acted ? 'acted' : ''} ${combinedFlash ? 'battle-anim-allout' : unit.status.burnTurns > 0 ? 'battle-anim-fire' : unit.acted ? 'battle-anim-hit' : ''}`}
                          style={{
                            borderColor: FACTION_META[unit.faction].color,
                            backgroundColor: FACTION_META[unit.faction].bg,
                          }}
                        >
                          {/* 第十六輪 2.5D 立體人物（等角站立、影子、待機律動、朝向；非可旋轉真3D） */}
                          <StandeeFigure
                            generalId={unit.generalId}
                            name={unit.generalName}
                            faction={unit.faction}
                            category={UNIT_MAP[unit.unitId]?.category}
                            size={30}
                            facing={facingByUnit[unit.id] || (unit.side === 'attacker' ? 'right' : 'left')}
                            idle={!uiSettings.skipAnimations}
                          />
                          <div className="token-name">{unit.generalName}</div>
                          <div className="token-troops">{formatTroops(unit.troops)}</div>
                          <div className="token-sub">
                            {UNIT_MAP[unit.unitId]?.category === 'navy' && t === 'water' ? '船・' : ''}{UNIT_MAP[unit.unitId]?.name.slice(0, 3)}
                            {unit.status.confusedTurns > 0 ? ' 暈' : ''}
                            {unit.status.burnTurns > 0 ? ' 火' : ''}
                            {unit.status.chainedTurns > 0 ? ' 鎖' : ''}
                            {unit.status.hidden ? ' 伏' : ''}
                            {(unit.status.woundedTurns || 0) > 0 ? ' 傷' : ''}
                            {(unit.status.aweTurns || 0) > 0 ? ' 威' : ''}
                          </div>
                          {!uiSettings.skipAnimations && lastLog.includes(unit.generalName) && /傷|損失/.test(lastLog) && (
                            <span className="damage-float">{lastLog.match(/(\d+)\s*傷/)?.[0] || '💥'}</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="terrain-legend">
              <span>平地(防0%)</span>
              <span>樹林(防+15% 伏兵/火+30%)</span>
              <span>山地(防+25% 高打低+15%)</span>
              <span>水域(水軍+30% 非水軍攻-20%)</span>
              <span>城牆(防+40% 守弓+1程)</span>
              <span>▲高地打低地+15%（高2級+25%）｜上坡多耗1移動</span>
              {battle.isSiege && <span>城牆狀態：{wallStateName}</span>}
            </div>
            {battle.isSiege && (
              <div className="castle-facade" title={`城門 ${battle.gateHp}/${battle.maxGateHp}｜城牆 ${battle.wallHp}/${battle.maxWallHp}（${wallStateName}）`}>
                <svg width="220" height="52" viewBox="0 0 220 52" role="img" aria-label={`城池立面（${wallStateName}）`}>
                  <rect x="6" y="18" width="34" height="34" fill="#7a6a55" stroke="#3f2d20" strokeWidth="1.5" />
                  <rect x="180" y="18" width="34" height="34" fill="#7a6a55" stroke="#3f2d20" strokeWidth="1.5" />
                  <rect x="40" y="26" width="140" height="26" fill="#8a7a5f" stroke="#3f2d20" strokeWidth="1.5" />
                  <rect x="40" y="20" width="12" height="7" fill="#8a7a5f" stroke="#3f2d20" />
                  <rect x="66" y="20" width="12" height="7" fill="#8a7a5f" stroke="#3f2d20" />
                  <rect x="142" y="20" width="12" height="7" fill="#8a7a5f" stroke="#3f2d20" />
                  <rect x="168" y="20" width="12" height="7" fill="#8a7a5f" stroke="#3f2d20" />
                  <rect x="100" y="6" width="20" height="14" fill="#b91c1c" />
                  <text x="110" y="17" textAnchor="middle" fontSize="9" fill="#fff" fontWeight="bold">{battle.targetNodeName}</text>
                  {battle.gateHp > 0 ? (
                    <g>
                      <path d="M100 52 L100 38 Q110 30 120 38 L120 52 Z" fill="#5b3a1e" stroke="#3f2d20" strokeWidth="1.5" />
                      <line x1="110" y1="34" x2="110" y2="52" stroke="#3f2d20" strokeWidth="1.5" />
                    </g>
                  ) : (
                    <g>
                      <path d="M100 52 L104 38 L116 38 L120 52 Z" fill="#1f2937" />
                      <polygon points="102,52 108,44 114,52" fill="#6b5d45" />
                      <polygon points="112,52 118,46 122,52" fill="#5b4a38" />
                    </g>
                  )}
                  {wallState === 'damaged' && (
                    <g stroke="#3f2d20" strokeWidth="1.8" fill="none">
                      <path d="M60 28 L66 38 L62 46" />
                      <path d="M160 28 L155 38" />
                    </g>
                  )}
                </svg>
                <span>
                  城門 {battle.gateHp}/{battle.maxGateHp}（{wallStateName}）｜城牆 {battle.wallHp}/{battle.maxWallHp}
                </span>
              </div>
            )}
          </div>

          {/* Right Controls & Logs */}
          <div className="battle-sidebar">
            {selectedUnit ? (
              <div className="unit-inspector">
                <div className="inspector-title">
                  {/* 第五輪：武將詳情有頭像＋事蹟 */}
                  <GeneralAvatar
                    generalId={selectedUnit.generalId}
                    name={selectedUnit.generalName}
                    faction={selectedUnit.faction}
                    primaryStat={GENERAL_SEED_MAP[selectedUnit.generalId]?.primaryStat || 'wu'}
                    size={52}
                  />
                  <div>
                    <strong>{selectedUnit.generalName}</strong>
                    <span>{UNIT_MAP[selectedUnit.unitId]?.name}</span>
                    <div className="deed-text">🏅 {getGeneralDeed(selectedUnit.generalId)}</div>
                    <div className="hint-text">
                      所在格高度 {(battle.elevation?.[selectedUnit.y]?.[selectedUnit.x] ?? 1)} 級
                      {((battle.elevation?.[selectedUnit.y]?.[selectedUnit.x] ?? 1) === 2 ? '（高地）' : '')}
                    </div>
                  </div>
                </div>
                <div className="stat-pills">
                  <span>兵力 {formatTroops(selectedUnit.troops)}/{formatTroops(selectedUnit.maxTroops)}</span>
                  <span>體力 {selectedUnit.stamina}/{selectedUnit.maxStamina}</span>
                  <span>士氣 {selectedUnit.morale}</span><span>Lv.{selectedUnit.level ?? 1}（等級加成武統智+{Math.min(29, Math.round(Math.max(0,(selectedUnit.level??1)-1)*0.3))}）</span>
                  <span>陣型 {FORMATIONS[selectedUnit.formation].name}</span>{selectedUnit.deputy && <span>副將 {selectedUnit.deputy.name}（武{selectedUnit.deputy.stats.wu} 統{selectedUnit.deputy.stats.tong}，攻+）</span>}{selectedUnit.altUnitId && <span>副兵裝 {UNIT_MAP[selectedUnit.altUnitId]?.name}</span>}
                </div>
                <div className="stat-pills">
                  {(() => {
                    // 第八輪：顯示基礎數值（與大地圖一致），有效值不同時標明加成／疲勞，不再看起來像兩組數值
                    const es = getEffectiveStats(selectedUnit, battle.units);
                    const fmt = (label: string, base: number, eff: number) =>
                      eff === base ? `${label} ${base}` : `${label} ${base}（有效 ${eff}）`;
                    return (
                      <>
                        <span>{fmt('武', selectedUnit.stats.wu, es.wu)}</span>
                        <span>{fmt('統', selectedUnit.stats.tong, es.tong)}</span>
                        <span>{fmt('智', selectedUnit.stats.zhi, es.zhi)}</span>{(selectedUnit.stamina / Math.max(1, selectedUnit.maxStamina) < 0.8 || (selectedUnit.status.woundedTurns || 0) > 0) && <span>有效值下降原因：{(selectedUnit.status.woundedTurns || 0) > 0 ? '負傷；' : ''}{selectedUnit.stamina / Math.max(1, selectedUnit.maxStamina) < 0.4 ? '體力低於40%疲勞（能力×0.65）' : selectedUnit.stamina / Math.max(1, selectedUnit.maxStamina) < 0.8 ? '體力低於80%疲勞（能力×0.85）' : ''}，休息／回體力可恢復</span>}
                      </>
                    );
                  })()}
                </div>

                {/* Actions */}
                <div className="action-section">
                  <div className="section-label">戰鬥指令</div>
                  <div className="btn-wrap">
                    {canHitGate && (
                      <button
                        className="btn-warning"
                        onClick={() => onUpdateBattle(attackGateOrWall(battle, selectedUnit.id))}
                      >
                        猛攻城門／城牆
                      </button>
                    )}
                    {/* 第五輪：出城迎擊——守軍衝出城門打城外敵軍，不用等在城裡被打 */}
                    {canSally && (
                      <button
                        className="btn-warning"
                        onClick={() => onUpdateBattle(sallyOutUnit(battle, selectedUnit.id))}
                        title="從城牆後經城門衝到城外一格，本回合還能攻擊"
                      >
                        出城迎擊（衝出城門）
                      </button>
                    )}
                    {!canSally && playerSide === 'defender' && isPlayerTurn && battle.isSiege && (() => {
                      const sallyUnit = battle.units.find(
                        (u) => u.side === 'defender' && u.troops > 0 && !u.moved && !u.acted && u.x >= wallCol
                      );
                      return sallyUnit ? (
                        <button
                          className="btn-warning"
                          onClick={() => { setSelectedId(sallyUnit.id); onUpdateBattle(sallyOutUnit(battle, sallyUnit.id)); }}
                          title="守軍衝出城門迎戰城外敵軍"
                        >
                          出城迎擊（{sallyUnit.generalName} 衝出城門）
                        </button>
                      ) : null;
                    })()}
                    {adjacentEnemy && (
                      <button
                        className="btn-danger"
                        onClick={() =>
                          onUpdateBattle(startBattleDuel(battle, selectedUnit.id, adjacentEnemy.id))
                        }
                      >
                        發起單挑（vs {adjacentEnemy.generalName}）
                      </button>
                    )}
                  </div>
                  {hint && <div className="hint-text">💡 {hint}</div>}
                  {!hint && !canHitGate && !adjacentEnemy && selectedUnit.side === battle.activeSide && (
                    <div className="hint-text">
                      {selectedUnit.acted
                        ? '本回合行動已用完，請按「結束本回合」。'
                        : '提示：移動到敵軍旁（射程內）點選敵軍即可攻擊；靠近城牆可猛攻城門；單挑需與敵軍鄰接。'}
                    </div>
                  )}
                </div>

                {/* 第十輪：全體攻擊／部分攻擊（合擊） */}
                <div className="action-section">
                  <div className="section-label">合擊（依人物與陣容判定，先看預覽）</div>
                  <div className="btn-wrap">
                    <button
                      className="btn-danger"
                      disabled={!allAvail.canOpen}
                      title={allAvail.canOpen ? undefined : allAvail.reasons.join('；')}
                      onClick={() => openCombined('all')}
                    >
                      ⚔ 全體攻擊{allAvail.shortReason ? `（${allAvail.shortReason}）` : ''}
                    </button>
                    <button
                      className="btn-warning"
                      disabled={!partialAvail.canOpen}
                      title={partialAvail.canOpen ? undefined : partialAvail.reasons.join('；')}
                      onClick={() => openCombined('partial')}
                    >
                      ⚔ 部分攻擊{partialAvail.shortReason ? `（${partialAvail.shortReason}）` : '（勾選武將）'}
                    </button>
                  </div>
                  <div className="hint-text">
                    全體：全部可參戰武將一起上，威力最大，耗體 12、冷卻 3 回合。
                    部分：勾 2 位以上但不是全部，耗體 8、每回合限 1 次，未參戰的還能行動。
                    {!allAvail.canOpen
                      ? ` 全體攻擊目前不能用：${allAvail.reasons.join('；')}。`
                      : ` 全體攻擊預估：攻擊力 ${allPreview.attackScore} vs 防禦力 ${allPreview.defenseScore}，約造成 ${allPreview.estimatedTotalDamage} 傷。`}
                    {!partialAvail.canOpen
                      ? ` 部分攻擊目前不能用：${partialAvail.reasons.join('；')}。`
                      : ` 部分攻擊可勾選 ${partialAvail.eligibleCount} 位可參戰武將中的一部分。`}
                  </div>
                </div>


                {/* 第十四輪兵種戰法/急行軍/工事/兵裝/火船/傷害預測 */}
                <div className="action-section">
                  <div className="section-label">兵種戰法與工事（第十四輪）</div>
                  {(() => { const tp = previewTactic(battle, selectedUnit.id, matchupEnemy?.id); const pd = matchupEnemy ? previewDamage(battle, selectedUnit.id, matchupEnemy.id) : null; return (
                    <div className="hint-text">
                      戰法【{tp?.tactic.name}】{tp?.tactic.desc}（射程 {tp?.tactic.range}、耗氣力 {tp?.tactic.staminaCost}、冷卻 {tp?.tactic.cooldown} 回合{(selectedUnit.tacticCooldownTurns || 0) > 0 ? `，冷卻中 ${selectedUnit.tacticCooldownTurns}` : ''}）
                      {matchupEnemy ? (() => { const d = manhattan(selectedUnit.x, selectedUnit.y, matchupEnemy.x, matchupEnemy.y); return d >= attackRange.min && d <= attackRange.max && pd ? `｜傷害預測（射程內）：普攻打 ${matchupEnemy.generalName} 約 ${pd.damage} 傷（對方剩 ${pd.targetRemaining}${pd.willKill ? '，可擊破' : ''}），反擊約 ${pd.counter}；戰法約 ${tp?.estimatedDamage} 傷` : `｜最近敵軍 ${matchupEnemy.generalName} 距離 ${d} 格，超出射程 ${attackRange.min}-${attackRange.max} 格，先移動靠近才顯示傷害預測`; })() : ''}
                    </div> ); })()}
                  <div className="btn-wrap">
                    <button className="btn-danger" disabled={selectedUnit.acted || selectedUnit.side !== battle.activeSide || (selectedUnit.tacticCooldownTurns || 0) > 0} onClick={() => { setMoveMenuUnitId(null); setTacticTargeting(true); setHint('請點戰法目標（攻擊戰法點敵軍，糧草接濟點友軍）。'); }}>
                      戰法・{tacticForUnit(selectedUnit).name}{(selectedUnit.tacticCooldownTurns || 0) > 0 ? `（冷卻${selectedUnit.tacticCooldownTurns}）` : ''}
                    </button>
                    <button className="btn-secondary" disabled={selectedUnit.acted || selectedUnit.side !== battle.activeSide || selectedUnit.forcedMarchUsed || selectedUnit.stamina < 10} onClick={() => onUpdateBattle(forcedMarch(battle, selectedUnit.id))} title="移動+3格，扣氣力10">
                      強行急行軍（+3格・氣力-10）
                    </button>
                    {selectedUnit.altUnitId && (
                      <button className="btn-secondary" disabled={selectedUnit.acted || selectedUnit.side !== battle.activeSide} onClick={() => onUpdateBattle(switchUnitType(battle, selectedUnit.id))}>
                        兵裝切換→{UNIT_MAP[selectedUnit.altUnitId]?.name}
                      </button>
                    )}
                    {battle.isNaval && (
                      <button className="btn-warning" disabled={selectedUnit.acted || selectedUnit.side !== battle.activeSide} onClick={() => { setMoveMenuUnitId(null); setFireShipTargeting(true); setHint('請點相鄰水域空格投放火船。'); }}>投放火船</button>
                    )}
                    {(battle.fireShips || []).filter((f) => f.side === playerSide).map((f) => (
                      <button key={f.id} className="btn-danger" onClick={() => { playSound('battle'); onUpdateBattle(detonateFireShip(battle, f.id)); }}>引爆火船（{f.x},{f.y}）</button>
                    ))}
                  </div>
                  <div className="btn-wrap">
                    {FORTIFICATIONS.map((f) => (
                      <button key={f.kind} className={`btn-mini ${fortKind === f.kind ? 'active' : ''}`} disabled={selectedUnit.acted || selectedUnit.side !== battle.activeSide || selectedUnit.stamina < f.staminaCost} title={`${f.desc}｜耐久${f.hp} 耗氣力${f.staminaCost}，${fortificationPlacementRule(f.kind)}，回合結束自動生效`} onClick={() => { setMoveMenuUnitId(null); if (fortKind === f.kind) { setFortKind(null); setHint(`已取消建【${f.name}】。`); } else { setFortKind(f.kind); setHint(`請點要建【${f.name}】的格子：${fortificationPlacementRule(f.kind)}。`); } }}>
                        建{f.name}{fortKind === f.kind ? '（再按取消）' : ''}
                      </button>
                    ))}
                    {(battle.fortifications || []).filter((f) => f.hp > 0 && f.side === playerSide && Math.abs(f.x - selectedUnit.x) + Math.abs(f.y - selectedUnit.y) <= 1 && f.hp < f.maxHp).map((f) => (
                      <button key={f.id} className="btn-mini" disabled={selectedUnit.acted} onClick={() => onUpdateBattle(repairFortification(battle, selectedUnit.id, f.id))}>修繕{FORT_MAP[f.kind].name}（{f.hp}/{f.maxHp}）</button>
                    ))}
                  </div>
                  <div className="hint-text">工事放置：陣／土壘可建在自己腳下或相鄰空格；箭樓／投石台／鼓樂台／埋火球只能建在相鄰空格，不能建腳下（斜角不算相鄰），建失敗會寫原因並保留選取可重點。工事回合結束自動齊射/鼓樂；陣減傷30%、土壘減傷40%、埋火球敵軍移動靠近/出城迎擊/回合結束相鄰都會引爆並留下火焰格。戰法對照：步兵突破、騎兵突出、弓兵亂射、水軍（艨艟/樓船/錦帆水軍）熊手拉人、攻城投石、補給接濟。狀態：混亂不能行動、負傷攻防下降、威風攻防上升。</div>
                </div>

                {/* Stratagems */}
                <div className="action-section">
                  <div className="section-label">
                    計謀施放 {castingStratagemId ? '（請點選戰場上目標）' : ''}
                  </div>
                  <div className="hint-text">火攻／火船：智力≥70 的武將可用（周瑜/陸遜/黃月英專屬強化），命中留下火焰地形；沒裝備也會出現在下面。</div>
                  <div className="btn-wrap">
                    {[
                      ...selectedUnit.equippedStratagems,
                      // 第八輪演義戰法入口：符合條件（智力門檻或專屬武將）就顯示按鈕，
                      // 不再只有圖鑑有列、戰場找不到（圍城斷糧／掘地道／詐敗誘敵／叫陣／劫糧道／勸降）
                      ...['restrain_morale', 'fire', 'siege_starve', 'tunnel', 'feigned_retreat', 'challenge', 'raid_supply', 'surrender'].filter(
                        (id) =>
                          !selectedUnit.equippedStratagems.includes(id) &&
                          (STRATAGEM_MAP[id]?.signatureGenerals.includes(selectedUnit.generalId) ||
                            selectedUnit.stats.zhi >= (STRATAGEM_MAP[id]?.zhiThreshold ?? 999))
                      ),
                    ]
                      .filter((id) => STRATAGEM_MAP[id]?.scope !== 'strategic')
                      .map((id) => {
                        const s = STRATAGEM_MAP[id];
                        const cd = selectedUnit.cooldowns[id] || 0;
                        return (
                          <button
                            key={id}
                            disabled={selectedUnit.acted || selectedUnit.side !== playerSide || selectedUnit.side !== battle.activeSide || cd > 0 || ((id === 'siege_starve' || id === 'tunnel') && !battle.isSiege)}
                            className={`btn-strat ${castingStratagemId === id ? 'active' : ''}`}
                            onClick={() => handleCastStratagemClick(id)}
                            title={`${s.effectDesc}｜專屬：${s.signatureDesc}`}
                          >
                            {s.name} (體{s.staminaCost}
                            {cd > 0 ? ` CD${cd}` : ''})
                          </button>
                        );
                      })}
                  </div>
                  {castingStratagemId && adjacentEnemy && (
                    <div className="hint-text">
                      {(() => {
                        const ch = calculateStratagemChance(
                          selectedUnit,
                          adjacentEnemy,
                          battle.units,
                          castingStratagemId
                        );
                        return `預估對 ${adjacentEnemy.generalName}：命中 ${Math.round(
                          ch.successRate * 100
                        )}%｜識破 ${Math.round(ch.seeThroughRate * 100)}%`;
                      })()}
                    </div>
                  )}
                </div>

                {/* 8 Formations — 第六輪：變陣只是變陣，不攻擊、不佔行動；變完要自己按攻擊／攻城才下令 */}
                <div className="action-section">
                  <div className="section-label">
                    切換八陣（耗體 5，每回合限變 1 次；變陣不攻擊）
                  </div>
                  {selectedUnit.formationChanged && (
                    <div className="hint-text">
                      已變陣 1 次（本回合）。變陣不會自動開打，請點選敵軍攻擊，或按「猛攻城門／城牆」下令。
                    </div>
                  )}
                  {matchupEnemy && (
                    <div className="hint-text">
                      對上 {matchupEnemy.generalName}（{FORMATIONS[matchupEnemy.formation].name}）：我方
                      {FORMATIONS[selectedUnit.formation].name}為
                      {formationMatchup(selectedUnit.formation, matchupEnemy.formation).label}（
                      {formationMatchup(selectedUnit.formation, matchupEnemy.formation).note}，
                      {formationMatchup(selectedUnit.formation, matchupEnemy.formation).winChanceDelta >= 0 ? '+' : ''}
                      {formationMatchup(selectedUnit.formation, matchupEnemy.formation).winChanceDelta}% 勝率）
                    </div>
                  )}
                  <div className="btn-wrap">
                    {(Object.keys(FORMATIONS) as FormationId[]).map((fid) => {
                      const f = FORMATIONS[fid];
                      const locked =
                        f.zhiReq && getEffectiveStats(selectedUnit, battle.units).zhi < f.zhiReq;
                      const mm = matchupEnemy
                        ? formationMatchup(fid, matchupEnemy.formation)
                        : null;
                      return (
                        <button
                          key={fid}
                          disabled={Boolean(locked) || selectedUnit.formationChanged || selectedUnit.side !== playerSide || selectedUnit.side !== battle.activeSide || selectedUnit.formation === fid}
                          className={`btn-mini ${selectedUnit.formation === fid ? 'active' : ''}`}
                          onClick={() =>
                            onUpdateBattle(switchUnitFormation(battle, selectedUnit.id, fid))
                          }
                          title={`${f.desc}｜對上${matchupEnemy ? matchupEnemy.generalName : '敵軍'}：${mm ? `${mm.label}（傷害 ×${mm.atkMult}）` : ''}`}
                        >
                          {f.name}
                          {mm && mm.relation !== 'even' ? (mm.relation === 'advantage' ? ' ▲' : ' ▼') : ''}
                        </button>
                      );
                    })}
                  </div>
                  <details>
                    <summary className="hint-text">陣剋表（點開看誰剋誰）</summary>
                    <div className="hint-text">
                      {(Object.keys(FORMATION_COUNTERS) as FormationId[]).map((fid) => (
                        <div key={fid}>
                          {FORMATION_COUNTERS[fid].name}（{FORMATION_COUNTERS[fid].role}）：剋
                          {FORMATION_COUNTERS[fid].counters.map((c) => FORMATION_COUNTERS[c].name).join('、')}
                          ；被
                          {FORMATION_COUNTERS[fid].counteredBy.map((c) => FORMATION_COUNTERS[c].name).join('、')}
                          剋
                        </div>
                      ))}
                      <div>剋對方：傷害 ×1.25、勝率 +12%；被對方剋：傷害 ×0.8、勝率 −12%。</div>
                    </div>
                  </details>
                </div>
              </div>
            ) : (
              <div className="hint-text">點擊棋盤上的己方部隊進行移動、攻擊或施計。</div>
            )}


            {/* 第十六輪：移動後選單（不擋棋盤、可取消） */}
            {selectedUnit && moveMenuUnitId === selectedUnit.id && !selectedUnit.acted && selectedUnit.side === battle.activeSide && (
              <div className="action-section move-menu" role="menu" aria-label="移動後選單">
                <div className="section-label">{selectedUnit.generalName} 移動完成，要做什麼？</div>
                <div className="btn-wrap">
                  <button className="btn-danger" onClick={() => { setMoveMenuUnitId(null); const enemies = battle.units.filter((u) => u.side !== selectedUnit.side && u.troops > 0); const nearest = [...enemies].sort((a,b)=>manhattan(a.x,a.y,selectedUnit.x,selectedUnit.y)-manhattan(b.x,b.y,selectedUnit.x,selectedUnit.y))[0]; if (!nearest) setHint('場上沒有敵軍可攻擊。'); else { const d = manhattan(nearest.x, nearest.y, selectedUnit.x, selectedUnit.y); setHint(d >= attackRange.min && d <= attackRange.max ? `攻擊：最近敵軍 ${nearest.generalName} 距離 ${d} 格，在射程 ${attackRange.min}-${attackRange.max} 格內，點他（紅框）即可攻擊。` : `還打不到：最近敵軍 ${nearest.generalName} 距離 ${d} 格，你的射程只有 ${attackRange.min}-${attackRange.max} 格，請先移動靠近 ${Math.max(1, d - attackRange.max)} 格，或用全體／部分攻擊。`); } }}>⚔ 攻擊</button>
                  <button className="btn-warning" onClick={() => { setMoveMenuUnitId(null); setHint('策略：用下方「計謀施放」選一計，再點目標。牽制專門降士氣。'); }}>🧠 策略</button>
                  <button className="btn-secondary" onClick={() => { setMoveMenuUnitId(null); setHint('道具：用下方「道具背包」選道具（回血／回氣力／解混亂）。'); }}>🎒 道具</button>
                  <button className="btn-secondary" onClick={() => { setMoveMenuUnitId(null); setHint('建工事：用下方「建陣／建箭樓／建埋火球」等按鈕選工事，再點格子。陣／土壘可建腳下，其餘只能建相鄰空格。'); }}>🧱 工事</button>
                  <button className="btn-secondary" onClick={() => { setMoveMenuUnitId(null); onUpdateBattle(restBattleUnit(battle, selectedUnit.id)); }}>💤 休息（體力+15 士氣+5）</button>
                  <button className="btn-mini" onClick={() => setMoveMenuUnitId(null)}>取消</button>
                </div>
              </div>
            )}

            {/* 第十六輪：道具背包 */}
            {selectedUnit && (
              <div className="action-section">
                <div className="section-label">道具背包（用掉本回合行動）</div>
                <div className="btn-wrap">
                  {BATTLE_ITEMS.map((item) => {
                    const count = battle.items?.[playerSide]?.[item.id] || 0;
                    return (
                      <button key={item.id} className="btn-secondary btn-sm" disabled={count <= 0 || selectedUnit.acted || selectedUnit.side !== battle.activeSide}
                        title={`${item.desc}｜背包 ${count} 個`}
                        onClick={() => { setMoveMenuUnitId(null); onUpdateBattle(useBattleItem(battle, selectedUnit.id, item.id)); }}>
                        {item.icon} {item.name}×{count}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 第十六輪：單挑距離提示＋部隊列表（點了捲到單位） */}
            <div className="action-section">
              <div className="section-label">單挑距離提示</div>
              {duelHints(battle.units, playerSide).map((h) => (
                <div key={h.unitId} className={`hint-text ${h.canDuelNow ? 'duel-ready' : ''}`}>{h.text}</div>
              ))}
              <div className="section-label" style={{ marginTop: 8 }}>部隊列表（點名字捲到單位）</div>
              <div className="btn-wrap">
                {battle.units.filter((u) => u.troops > 0).map((u) => (
                  <button key={u.id} className={`btn-mini ${u.side === playerSide ? '' : 'enemy-chip'}`}
                    onClick={() => {
                      setFocusUnitId(u.id);
                      if (u.side === playerSide) setSelectedId(u.id);
                      document.querySelector(`[data-unit-id="${u.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
                      setHint(`${u.generalName} 在 (${u.x},${u.y})，兵力 ${formatTroops(u.troops)}${u.side === playerSide ? '，已選取' : '（敵軍，只定位不下令）'}。`);
                    }}>
                    {u.side === playerSide ? '🟢' : '🔴'} {u.generalName} Lv.{u.level ?? 1}（{formatTroops(u.troops)}）
                  </button>
                ))}
              </div>
            </div>

            <div className="battle-log-box">
              <div className="section-label">💬 快捷喊話{battle.quickPlay?.onlineRoomCode ? `（房間 ${battle.quickPlay.onlineRoomCode}，同步給對手）` : '（本地／同機）'}</div>
              <div className="btn-wrap">
                {QUICK_CHAT_PHRASES.map((phrase) => (
                  <button key={phrase} className="btn-mini" onClick={() => {
                    const profile = loadProfile();
                    saveProfile({ ...profile, chatLog: [...profile.chatLog, { from: '我', text: phrase, at: Date.now() }].slice(-50) });
                    onUpdateBattle({ ...battle, chatMessages: [...(battle.chatMessages || []), { from: '我', text: phrase, at: Date.now() }].slice(-30), logs: [...battle.logs, `【喊話】我：${phrase}`] });
                    if (battle.quickPlay?.onlineRoomCode) void sendRoomChat(battle.quickPlay.onlineRoomCode, '我', phrase);
                  }}>{phrase}</button>
                ))}
              </div>
              {(battle.chatMessages || []).slice(-5).map((m, i) => (
                <div key={i} className="hint-text">{m.from}：{m.text}</div>
              ))}
              <div className="section-label">戰報紀錄</div>
              <div className="log-list">
                {battle.logs
                  .slice()
                  .reverse()
                  .map((line, i) => (
                    <div key={i} className="log-line">
                      {line}
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>

        {/* 第十輪合擊預覽：參戰人物、攻擊力、防禦力、陣剋、預估傷害看懂再按 */}
        {combinedMode && combinedPreview && (
          <div className="modal-overlay combined-overlay" onClick={() => setCombinedMode(null)}>
            <div className="modal-card wide combined-card" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3>
                  ⚔ {COMBINED_ATTACK_RULES[combinedMode].name}預覽
                  {combinedMode === 'partial' ? '（勾選要一起打的武將）' : '（全部可參戰武將一起上）'}
                </h3>
                <button className="btn-mini" onClick={() => setCombinedMode(null)}>
                  取消
                </button>
              </div>
              <div className="combined-scroll">
                {combinedMode === 'partial' && (
                  <div className="sub-box">
                    <div className="section-label">
                      勾選參戰武將（2 位以上、不是全部；可參戰共 {partialPreview.eligibleCount} 位）
                    </div>
                    <div className="btn-wrap">
                      {battle.units
                        .filter((u) => u.side === playerSide && u.troops > 0)
                        .map((u) => {
                          const inPreview = partialPreview.participants.some((p) => p.unitId === u.id);
                          const excluded = partialPreview.excluded.find((x) => x.generalName === u.generalName);
                          const checked = partialPickIds.includes(u.id);
                          return (
                            <label key={u.id} className="check-item" title={excluded?.reason}>
                              <input
                                type="checkbox"
                                checked={checked && !excluded}
                                disabled={Boolean(excluded)}
                                onChange={(e) =>
                                  setPartialPickIds((prev) =>
                                    e.target.checked
                                      ? [...prev, u.id]
                                      : prev.filter((id) => id !== u.id)
                                  )
                                }
                              />
                              {u.generalName}（{UNIT_MAP[u.unitId]?.name} {formatTroops(u.troops)}）
                              {excluded ? `（${excluded.reason}）` : inPreview ? '' : ''}
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
                <div className="sub-box">
                  <div className="section-label">
                    參戰人物（攻擊力 {combinedPreview.attackScore}）
                  </div>
                  {combinedPreview.participants.map((p) => (
                    <div key={p.unitId} className="hint-text">
                      {p.generalName}（{p.unitName}・{p.formationName}）武 {p.wu}／統 {p.tong}／兵{' '}
                      {formatTroops(p.troops)}／體 {p.stamina}／士氣 {p.morale} → 攻擊點 {p.attackPoints}
                    </div>
                  ))}
                  {combinedPreview.participants.length === 0 && (
                    <div className="hint-text">還沒有參戰武將。</div>
                  )}
                  {combinedPreview.excluded.length > 0 && (
                    <div className="hint-text">
                      不能參戰：{combinedPreview.excluded.map((x) => `${x.generalName}（${x.reason}）`).join('、')}
                    </div>
                  )}
                </div>
                <div className="sub-box">
                  <div className="section-label">
                    敵方防禦（防禦力 {combinedPreview.defenseScore}，陣剋{combinedPreview.formationLabel} ×
                    {combinedPreview.formationMult.toFixed(2)}，{combinedPreview.compositionNote}）
                  </div>
                  {combinedPreview.targets.map((t) => (
                    <div key={t.unitId} className="hint-text">
                      {t.generalName}（{t.unitName}・{t.formationName}）統 {t.tong}／兵{' '}
                      {formatTroops(t.troops)}／防禦點 {t.defensePoints} → 預估損失{' '}
                      {t.estimatedDamage} 兵（{t.estimatedPct}%）
                    </div>
                  ))}
                  <div>
                    預估總傷害 <strong>{combinedPreview.estimatedTotalDamage}</strong>，敵軍反擊約{' '}
                    <strong>{combinedPreview.estimatedCounterDamage}</strong>
                    {combinedPreview.gateDamage > 0
                      ? `，城門 -${combinedPreview.gateDamage}、城牆 -${combinedPreview.wallDamage}`
                      : ''}
                    。
                  </div>
                </div>
                <div className="sub-box">
                  <div className="section-label">判定公式（透明計算）</div>
                  {combinedPreview.formulaLines.map((line, i) => (
                    <div key={i} className="hint-text">
                      {line}
                    </div>
                  ))}
                  {combinedPreview.reasons.map((r) => (
                    <div key={r} className="hint-text attack-error">
                      ⚠️ {r}
                    </div>
                  ))}
                </div>
              </div>
              <div className="modal-footer">
                <button className="btn-secondary" onClick={() => setCombinedMode(null)}>
                  先不打
                </button>
                <button
                  className="btn-danger"
                  disabled={!combinedPreview.canUse}
                  title={combinedPreview.canUse ? undefined : combinedPreview.reasons.join('；')}
                  onClick={confirmCombined}
                >
                  {COMBINED_ATTACK_RULES[combinedMode].name}！
                </button>
              </div>
            </div>
          </div>
        )}

        {showHowTo && <HowToPlayModal onClose={() => setShowHowTo(false)} />}

        {/* 5-Round Duel Modal */}
        {battle.duel && (
          <div className="duel-overlay">
            <div className="duel-card battle-anim-duel">
              <h3>武將單挑（第 {battle.duel.round} / 5 合）</h3><div className="battle-quote">💬 {battle.duel.attackerName}：「{quoteFor(battle.units.find((u) => u.id === battle.duel!.attackerUnitId)?.generalId || '', battle.duel.attackerName, () => 0)}」 vs {battle.duel.defenderName}：「{quoteFor(battle.units.find((u) => u.id === battle.duel!.defenderUnitId)?.generalId || '', battle.duel.defenderName, () => 0)}」</div><div className="hint-text">相剋：猛攻打斷必殺、必殺破防禦、防禦反猛攻、反擊剋猛攻。挨打/防禦反擊成功漲鬥志，贏者威風、敗者部隊大損負傷。</div>
              <div className="duel-bars">
                <div className="duel-fighter">
                  {(() => { const u = battle.units.find((x) => x.id === battle.duel!.attackerUnitId); return u ? <GeneralAvatar generalId={u.generalId} name={u.generalName} faction={u.faction} primaryStat={GENERAL_SEED_MAP[u.generalId]?.primaryStat || 'wu'} size={56} /> : null; })()}
                  <strong>{battle.duel.attackerName}</strong>（武 {battle.duel.attackerWu}）
                  <div>
                    HP: {battle.duel.attackerHp}/{battle.duel.attackerMaxHp}｜鬥志 {battle.duel.attackerFightingSpirit || 0}/100｜體力:{' '}
                    {battle.duel.attackerStamina}
                  </div>
                </div>
                <div className="vs-badge">VS</div>
                <div className="duel-fighter">
                  {(() => { const u = battle.units.find((x) => x.id === battle.duel!.defenderUnitId); return u ? <GeneralAvatar generalId={u.generalId} name={u.generalName} faction={u.faction} primaryStat={GENERAL_SEED_MAP[u.generalId]?.primaryStat || 'wu'} size={56} /> : null; })()}
                  <strong>{battle.duel.defenderName}</strong>（武 {battle.duel.defenderWu}）
                  <div>
                    HP: {battle.duel.defenderHp}/{battle.duel.defenderMaxHp}｜鬥志 {battle.duel.defenderFightingSpirit || 0}/100｜體力:{' '}
                    {battle.duel.defenderStamina}
                  </div>
                </div>
              </div>

              {!battle.duel.finished ? (
                <div className="duel-moves">
                  {(
                    [
                      ['heavy', '猛攻（高傷、怕防禦反擊）'],
                      ['defend', '防禦（減傷並反擊猛攻，鬥志+）'],
                      ['counter', '反擊（剋猛攻、被必殺剋）'],
                      ['ultimate', '無雙必殺（耗體20+鬥志30、破防1.6倍、怕猛攻打斷）'],
                      ['trick', '暗器／拖刀計（HP<40%必中1.5倍，限1次）'],
                    ] as [DuelMove, string][]
                  ).map(([mv, desc]) => (
                    <button
                      key={mv}
                      className="btn-secondary"
                      disabled={
                        (mv === 'ultimate' && (battle.duel!.attackerStamina < 20 || (battle.duel!.attackerFightingSpirit || 0) < 30)) ||
                        (mv === 'trick' &&
                          (battle.duel!.attackerTrickUsed ||
                            battle.duel!.attackerHp >= battle.duel!.attackerMaxHp * 0.4))
                      }
                      onClick={() => onUpdateBattle(resolveDuelRound(battle, mv))}
                    >
                      {desc}
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  className="btn-primary"
                  onClick={handleCloseDuel}
                >
                  結束單挑並返回戰場
                </button>
              )}

              <div className="log-list small">
                {battle.duel.logs.map((l, idx) => (
                  <div key={idx} className="log-line">
                    {l}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
