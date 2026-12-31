import React, { useEffect, useRef, useState } from 'react';
import { StandeeFigure } from './StandeeFigure';
import { FACTION_META } from '../data/maps';
import { formatTroops } from '../utils/format';
import { hasPortrait, portraitUrl } from '../data/portraits';
import { FactionId, GameMode, General, MapNode, MarchOrder } from '../types/game';

interface StrategicMapProps {
  nodes: MapNode[];
  selectedNodeId: string | null;
  onSelectNode: (id: string) => void;
  marches: MarchOrder[];
  nowMs: number;
  turn: number;
  mode: GameMode;
  playerFaction: FactionId;
  bountyFaction?: FactionId | null;
  generals?: General[]; // 第五輪：城池指標要顯示駐守大將（看 cityId／防禦預案）
  focusNode?: { nodeId: string; nonce: number } | null; // 第十六輪點武將捲地圖
}

export const StrategicMap: React.FC<StrategicMapProps> = ({
  nodes,
  selectedNodeId,
  onSelectNode,
  marches,
  nowMs,
  turn,
  mode,
  playerFaction,
  bountyFaction,
  generals = [],
  focusNode = null,
}) => {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // 第七輪手機操作：地圖可拖曳平移＋按鈕縮放（觸控 pointer 事件，桌面滑鼠也能拖）。
  // 拖超過 6px 就不算點城，避免滑地圖時誤選城池。
  const [view, setView] = useState({ x: 0, y: 0, w: 980 });
  const dragRef = useRef<{ startX: number; startY: number; viewX: number; viewY: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const viewH = (view.w * 600) / 980;
  const clampView = (v: { x: number; y: number; w: number }) => {
    const w = Math.max(320, Math.min(980, v.w));
    const h = (w * 600) / 980;
    return {
      w,
      x: Math.max(0, Math.min(980 - w, v.x)),
      y: Math.max(0, Math.min(600 - h, v.y)),
    };
  };
  const zoomBy = (factor: number) =>
    setView((v) => {
      const w = Math.max(320, Math.min(980, v.w * factor));
      return clampView({ w, x: v.x + (v.w - w) / 2, y: v.y + ((v.w - w) * 600) / 980 / 2 });
    });

  // 第十六輪：點武將列表捲地圖到他所在的城（放大置中）
  useEffect(() => {
    if (!focusNode) return;
    const node = nodes.find((n) => n.id === focusNode.nodeId);
    if (!node) return;
    setView(clampView({ w: 520, x: node.x - 260, y: node.y - 160 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNode?.nonce]);

  const centerOn = (node: MapNode) => {
    onSelectNode(node.id);
    setView((v) => clampView({ ...v, x: node.x - v.w / 2, y: node.y - (v.w * 600) / 980 / 2 }));
  };

  // 偵察情報只在期限內有效：快速遊戲看回合，大亂鬥看時間戳
  const scoutVisible = (node: MapNode) => {
    if (node.owner === playerFaction) return true;
    if (mode === 'battle_royale') {
      return node.scoutedUntilMs !== undefined && node.scoutedUntilMs > nowMs;
    }
    return node.scoutedUntilTurn !== undefined && node.scoutedUntilTurn > turn;
  };

  const edges: { a: MapNode; b: MapNode }[] = [];
  const seen = new Set<string>();
  for (const n of nodes) {
    for (const nbId of n.neighbors) {
      const nb = nodeMap.get(nbId);
      if (!nb) continue;
      const key = [n.id, nb.id].sort().join('--');
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({ a: n, b: nb });
      }
    }
  }

  return (
    <div className="map-wrapper" style={{ position: 'relative' }}>
      <div className="map-zoom-controls">
        <button type="button" className="touch-target" onClick={() => zoomBy(0.75)} aria-label="放大地圖">＋</button>
        <button type="button" className="touch-target" onClick={() => zoomBy(1.33)} aria-label="縮小地圖">－</button>
        <button type="button" className="touch-target" onClick={() => setView({ x: 0, y: 0, w: 980 })}>全圖</button>
      </div>
      <svg
        viewBox={`${view.x} ${view.y} ${view.w} ${viewH}`}
        className="strategic-svg"
        style={{ touchAction: 'none', cursor: 'grab' }}
        onPointerDown={(e) => {
          dragRef.current = { startX: e.clientX, startY: e.clientY, viewX: view.x, viewY: view.y, moved: false };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const scale = view.w / Math.max(1, rect.width);
          const dx = (e.clientX - d.startX) * scale;
          const dy = (e.clientY - d.startY) * scale;
          if (Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY) > 6) d.moved = true;
          if (d.moved) setView((v) => clampView({ ...v, x: d.viewX - dx, y: d.viewY - dy }));
        }}
        onPointerUp={() => {
          if (dragRef.current?.moved) {
            suppressClickRef.current = true;
            setTimeout(() => { suppressClickRef.current = false; }, 50);
          }
          dragRef.current = null;
        }}
        onPointerLeave={() => { dragRef.current = null; }}
      >
        <defs>
          {/* Warm antique silk-parchment map background */}
          <radialGradient id="parchmentBg" cx="50%" cy="48%" r="65%">
            <stop offset="0%" stopColor="#3c3020" />
            <stop offset="55%" stopColor="#2a2117" />
            <stop offset="100%" stopColor="#1b150e" />
          </radialGradient>

          <linearGradient id="riverGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#2c5f7c" stopOpacity="0.45" />
            <stop offset="50%" stopColor="#3b7ea1" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#25546e" stopOpacity="0.45" />
          </linearGradient>

          <linearGradient id="seaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1e3c4f" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#132938" stopOpacity="0.7" />
          </linearGradient>

          <pattern id="silkGrid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path
              d="M 48 0 L 0 0 0 48"
              fill="none"
              stroke="#c9a25e"
              strokeWidth="0.45"
              strokeOpacity="0.14"
            />
          </pattern>

          <filter id="nodeGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#000" floodOpacity="0.7" />
          </filter>
        </defs>

        {/* Base Silk Parchment */}
        <rect x="0" y="0" width="980" height="600" fill="url(#parchmentBg)" />
        <rect x="0" y="0" width="980" height="600" fill="url(#silkGrid)" />

        {/* Eastern Sea (東海) */}
        <path
          d="M 885 0 C 920 110, 945 210, 930 340 C 920 450, 955 520, 980 600 L 980 0 Z"
          fill="url(#seaGrad)"
        />
        <text x="945" y="290" fill="#7fb4cf" fontSize="14" opacity="0.45" letterSpacing="4">
          東海
        </text>

        {/* Yellow River (黃河) */}
        <path
          d="M 30 95 C 140 120, 220 150, 320 140 C 440 130, 560 115, 680 130 C 780 145, 860 120, 960 135"
          fill="none"
          stroke="url(#riverGrad)"
          strokeWidth="13"
          strokeLinecap="round"
        />
        <text x="455" y="105" fill="#89bdd6" fontSize="11" opacity="0.5" letterSpacing="3">
          黃河
        </text>

        {/* Yangtze River (長江) */}
        <path
          d="M 80 480 C 190 475, 290 450, 420 440 C 540 430, 620 410, 740 390 C 830 375, 895 365, 965 385"
          fill="none"
          stroke="url(#riverGrad)"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <text x="530" y="458" fill="#89bdd6" fontSize="11" opacity="0.5" letterSpacing="3">
          長江
        </text>

        {/* Ink-Wash Mountain Ranges (秦嶺、巴蜀、太行、南嶺) */}
        <g fill="#5b4932" opacity="0.34">
          {/* 秦嶺 / 關中 */}
          <polygon points="150,245 190,198 230,245" />
          <polygon points="195,250 240,205 285,250" />
          <polygon points="255,245 295,212 335,245" />
          {/* 巴蜀群山 */}
          <polygon points="55,390 100,335 145,390" />
          <polygon points="75,455 115,408 155,455" />
          {/* 太行 / 北方山脈 */}
          <polygon points="585,95 620,55 655,95" />
          <polygon points="445,88 480,52 515,88" />
          {/* 南中群山 */}
          <polygon points="240,585 280,535 320,585" />
          <polygon points="335,590 375,548 415,590" />
        </g>

        {/* Decorative Compass Rose & Map Frame */}
        <rect
          x="10"
          y="10"
          width="960"
          height="580"
          fill="none"
          stroke="#c9a25e"
          strokeWidth="1.5"
          strokeOpacity="0.45"
          rx="6"
        />
        <rect
          x="16"
          y="16"
          width="948"
          height="568"
          fill="none"
          stroke="#c9a25e"
          strokeWidth="0.6"
          strokeOpacity="0.25"
          rx="4"
        />
        <g transform="translate(60, 540)" opacity="0.45">
          <circle cx="0" cy="0" r="22" fill="none" stroke="#c9a25e" strokeWidth="1" />
          <polygon points="0,-20 4,-4 0,-8 -4,-4" fill="#e2b96f" />
          <polygon points="0,20 4,4 0,8 -4,4" fill="#8b6f3f" />
          <text x="0" y="-25" textAnchor="middle" fill="#e2b96f" fontSize="10">北</text>
        </g>

        {/* Roads */}
        {edges.map(({ a, b }) => {
          const isPassBlocked =
            (a.type === 'pass' && a.owner !== playerFaction && a.owner !== 'neutral') ||
            (b.type === 'pass' && b.owner !== playerFaction && b.owner !== 'neutral');
          return (
            <g key={`${a.id}-${b.id}`}>
              <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="#0c0906"
                strokeWidth={isPassBlocked ? 5 : 4}
                opacity={0.45}
              />
              <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={isPassBlocked ? '#ef4444' : '#d2b47c'}
                strokeWidth={isPassBlocked ? 2.5 : 2}
                strokeDasharray={isPassBlocked ? '6 4' : undefined}
                opacity={0.8}
              />
            </g>
          );
        })}

        {/* Active Marches (Battle Royale real-time movement) */}
        {marches.map((m) => {
          // 已抵達的行軍不畫標記（狀態已清掉是正常路徑；這裡多一道防線，避免殘留）
          if (m.arriveTimeMs <= nowMs) return null;
          const from = nodeMap.get(m.fromNodeId);
          const to = nodeMap.get(m.toNodeId);
          if (!from || !to) return null;
          const total = Math.max(1, m.arriveTimeMs - m.startTimeMs);
          const prog = Math.max(0, Math.min(1, (nowMs - m.startTimeMs) / total));
          const cx = from.x + (to.x - from.x) * prog;
          const cy = from.y + (to.y - from.y) * prog;
          const remSec = Math.max(0, Math.ceil((m.arriveTimeMs - nowMs) / 1000));
          const meta = FACTION_META[m.owner];
          return (
            <g key={m.id}>
              <line
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={meta.color}
                strokeWidth={3}
                strokeDasharray="5 4"
              />
              <circle cx={cx} cy={cy} r={11} fill={meta.color} stroke="#fef3c7" strokeWidth={2} />
              <text x={cx} y={cy - 15} textAnchor="middle" fill="#fef3c7" fontSize="11" fontWeight="bold">
                {m.isFake ? '疑兵' : `${formatTroops(m.troops)}`} ({remSec}s)
              </text>
            </g>
          );
        })}

        {/* Map Nodes */}
        {nodes.map((node) => {
          const meta = FACTION_META[node.owner];
          const isSelected = node.id === selectedNodeId;
          // 大城與名城同級顯示（大圓＋金邊＋內圈）；小城／中城依次縮小
          const isLarge = node.tier === 'capital' || node.tier === 'famous';
          const r = isLarge ? 24 : node.tier === 'medium' ? 19 : 15;
          const totalGarrison = Object.values(node.garrisonTroops).reduce((s, v) => s + v, 0);
          const isBounty = bountyFaction && node.owner === bountyFaction;

          return (
            <g
              key={node.id}
              onClick={() => { if (!suppressClickRef.current) onSelectNode(node.id); }}
              style={{ cursor: 'pointer' }}
              filter="url(#nodeGlow)"
            >
              {/* 第七輪：透明大觸控圈，手機手指好點、不誤觸鄰城 */}
              <circle cx={node.x} cy={node.y} r={r + 12} fill="transparent" />
              {isSelected && (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={r + 8}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth={3}
                  strokeDasharray="4 2"
                />
              )}

              {node.type === 'pass' ? (
                <rect
                  x={node.x - r}
                  y={node.y - r * 0.8}
                  width={r * 2}
                  height={r * 1.6}
                  rx={4}
                  fill={meta.bg}
                  stroke={isSelected ? '#fbbf24' : '#e2b96f'}
                  strokeWidth={2.5}
                />
              ) : node.type === 'ferry' ? (
                <polygon
                  points={`${node.x},${node.y - r} ${node.x + r},${node.y} ${node.x},${node.y + r} ${node.x - r},${node.y}`}
                  fill={meta.bg}
                  stroke={isSelected ? '#fbbf24' : '#38bdf8'}
                  strokeWidth={2.5}
                />
              ) : (
                <>
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={r}
                    fill={meta.bg}
                    stroke={isSelected ? '#fbbf24' : isLarge ? '#e2b96f' : meta.border}
                    strokeWidth={isLarge ? 3.5 : 2.5}
                  />
                  {isLarge && (
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={r - 4}
                      fill="none"
                      stroke="#fde68a"
                      strokeWidth={0.8}
                      strokeOpacity={0.6}
                    />
                  )}
                  {/* 第五輪：大城／名城加城垛，看起來更像城池（固定大小，不隨狀態變） */}
                  {isLarge && node.type === 'city' && (
                    <g fill={meta.bg} stroke="#e2b96f" strokeWidth="1">
                      <rect x={node.x - 14} y={node.y - r - 7} width="6" height="7" />
                      <rect x={node.x - 3} y={node.y - r - 7} width="6" height="7" />
                      <rect x={node.x + 8} y={node.y - r - 7} width="6" height="7" />
                    </g>
                  )}
                </>
              )}

              {/* Faction Seal */}
              <text
                x={node.x}
                y={node.y + 4}
                textAnchor="middle"
                fill={meta.color}
                fontSize={isLarge ? 13 : 11}
                fontWeight="bold"
              >
                {meta.name}
              </text>

              {/* City Name Pill */}
              <rect
                x={node.x - 32}
                y={node.y + r + 3}
                width={64}
                height={16}
                rx={4}
                fill="#17120c"
                fillOpacity={0.82}
                stroke="#c9a25e"
                strokeOpacity={0.3}
                strokeWidth={0.8}
              />
              <text
                x={node.x}
                y={node.y + r + 15}
                textAnchor="middle"
                fill="#f5ebd6"
                fontSize="11"
                fontWeight="600"
              >
                {node.name}
              </text>

              {/* Garrison & Badges */}
              <text
                x={node.x}
                y={node.y - r - 6}
                textAnchor="middle"
                fill="#fde68a"
                fontSize="10"
                fontWeight="600"
              >
                {node.owner === playerFaction && node.defensePreset.generalIds.length > 0 ? '🛡' : ''}
                {scoutVisible(node) ? `${formatTroops(totalGarrison)}兵` : ''}
                {node.hasEmperor ? ' 👑獻' : ''}
                {node.isCapitalTarget ? ' ★皇' : ''}
                {node.hasTreasureBox ? ' 🎁寶' : ''}
                {isBounty ? ' 🎯懸賞' : ''}
              </text>

              {/* 第五輪：城池指標——駐守大將＋兵力，一眼看到這座城有誰守、多少兵。
                  敵城要偵察過才看得到將領名字，沒偵察只顯示兵力未知。 */}
              {(() => {
                // 第八輪：一將一地——指標只認 cityId 駐守，不再把防禦預案名單也算進來，
                // 否則劇本把武將移到別城後，原城預案還會顯示他在兩座城（赤壁劉備同時在漢中／夷陵）。
                const stationed = generals.filter(
                  (g) => !g.capturedBy && !g.transfer && g.cityId === node.id
                );
                const portraitGen = scoutVisible(node)
                  ? stationed.find((g) => hasPortrait(g.id))
                  : undefined;
                const names = [...new Set(stationed.map((g) => g.name))];
                const label = scoutVisible(node)
                  ? `${names.length > 0 ? `${names.join('·')}（${names.length}將）` : '無大將'}｜${formatTroops(totalGarrison)}兵`
                  : '？兵力未知';
                const w = Math.max(64, label.length * 11 + 12);
                return (
                  <g>
                    {portraitGen && (
                      <>
                        <clipPath id={`portrait-clip-${node.id}`}>
                          <circle cx={node.x + r + 2} cy={node.y - r + 2} r={11} />
                        </clipPath>
                        <image
                          href={portraitUrl(portraitGen.id)}
                          x={node.x + r - 9}
                          y={node.y - r - 9}
                          width={22}
                          height={22}
                          preserveAspectRatio="xMidYMid slice"
                          clipPath={`url(#portrait-clip-${node.id})`}
                        />
                        <circle
                          cx={node.x + r + 2}
                          cy={node.y - r + 2}
                          r={11}
                          fill="none"
                          stroke="#e2b96f"
                          strokeWidth={1.5}
                        />
                      </>
                    )}
                    <rect
                      x={node.x - w / 2}
                      y={node.y + r + 21}
                      width={w}
                      height={15}
                      rx={4}
                      fill="#17120c"
                      fillOpacity={0.85}
                      stroke="#c9a25e"
                      strokeOpacity={0.35}
                      strokeWidth={0.8}
                    />
                    <text
                      x={node.x}
                      y={node.y + r + 32}
                      textAnchor="middle"
                      fill="#e7d9b8"
                      fontSize="10"
                    >
                      {label}
                    </text>
                  </g>
                );
              })()}
            </g>
          );
        })}
      </svg>
      {/* 第十六輪小地圖：全場城池位置，點了移動視角並選城 */}
      <div className="minimap" aria-label="小地圖">
        <svg viewBox="0 0 980 600" className="minimap-svg">
          <rect width="980" height="600" fill="#241b10" />
          {edges.map(({ a, b }) => (
            <line key={`m-${a.id}-${b.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#8a6d3b" strokeWidth="6" opacity="0.6" />
          ))}
          <rect x={view.x} y={view.y} width={view.w} height={viewH} fill="none" stroke="#fbbf24" strokeWidth="10" />
          {nodes.map((node) => (
            <circle
              key={`m-${node.id}`}
              cx={node.x}
              cy={node.y}
              r={node.id === selectedNodeId ? 34 : 24}
              fill={FACTION_META[node.owner].color}
              stroke={node.id === selectedNodeId ? '#fbbf24' : '#17120c'}
              strokeWidth="8"
              style={{ cursor: 'pointer' }}
              onClick={() => centerOn(node)}
            >
              <title>{node.name}（點了移動視角）</title>
            </circle>
          ))}
        </svg>
        <div className="minimap-label">小地圖（點城移動視角）</div>
      </div>
      {/* 第十六輪：選中城池的駐將以 2.5D 立體人物站出來 */}
      {(() => {
        const sel = nodes.find((n) => n.id === selectedNodeId);
        const stationed = sel ? generals.filter((g) => !g.capturedBy && !g.transfer && g.cityId === sel.id) : [];
        if (!sel || stationed.length === 0) return null;
        return (
          <div className="map-standees" aria-label={`${sel.name}駐將共 ${stationed.length} 位（可左右捲動）`}>
            {stationed.map((g) => (
              <div key={g.id} className="map-standee">
                <StandeeFigure generalId={g.id} name={g.name} faction={g.faction} size={40} />
                <span>{g.name} Lv.{g.level}</span>
              </div>
            ))}
          </div>
        );
      })()}
    </div>
  );
};
