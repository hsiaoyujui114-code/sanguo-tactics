import React from 'react';
import { FACTION_META } from '../data/maps';
import { FactionId, MapNode, MarchOrder } from '../types/game';

interface StrategicMapProps {
  nodes: MapNode[];
  selectedNodeId: string | null;
  onSelectNode: (id: string) => void;
  marches: MarchOrder[];
  nowMs: number;
  playerFaction: FactionId;
  bountyFaction?: FactionId | null;
}

export const StrategicMap: React.FC<StrategicMapProps> = ({
  nodes,
  selectedNodeId,
  onSelectNode,
  marches,
  nowMs,
  playerFaction,
  bountyFaction,
}) => {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // Deduplicate edges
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
    <div className="map-wrapper">
      <svg viewBox="0 0 980 600" className="strategic-svg">
        <defs>
          <pattern id="gridDots" width="40" height="40" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1" fill="#1e293b" />
          </pattern>
        </defs>
        <rect x="0" y="0" width="980" height="600" fill="#0f172a" />
        <rect x="0" y="0" width="980" height="600" fill="url(#gridDots)" />

        {/* Roads */}
        {edges.map(({ a, b }) => {
          const isPassBlocked =
            (a.type === 'pass' && a.owner !== playerFaction && a.owner !== 'neutral') ||
            (b.type === 'pass' && b.owner !== playerFaction && b.owner !== 'neutral');
          return (
            <line
              key={`${a.id}-${b.id}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={isPassBlocked ? '#ef4444' : '#475569'}
              strokeWidth={isPassBlocked ? 2.5 : 2}
              strokeDasharray={isPassBlocked ? '6 4' : undefined}
              opacity={0.75}
            />
          );
        })}

        {/* Active Marches (Battle Royale real-time movement) */}
        {marches.map((m) => {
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
                strokeDasharray="4 4"
              />
              <circle cx={cx} cy={cy} r={10} fill={meta.color} stroke="#fff" strokeWidth={2} />
              <text x={cx} y={cy - 14} textAnchor="middle" fill="#fff" fontSize="11" fontWeight="bold">
                {m.isFake ? '疑兵' : `${m.troops}`} ({remSec}s)
              </text>
            </g>
          );
        })}

        {/* Nodes */}
        {nodes.map((node) => {
          const meta = FACTION_META[node.owner];
          const isSelected = node.id === selectedNodeId;
          const r = node.tier === 'capital' ? 24 : node.tier === 'medium' ? 19 : 15;
          const totalGarrison = Object.values(node.garrisonTroops).reduce((s, v) => s + v, 0);
          const isBounty = bountyFaction && node.owner === bountyFaction;

          return (
            <g
              key={node.id}
              onClick={() => onSelectNode(node.id)}
              style={{ cursor: 'pointer' }}
            >
              {isSelected && (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={r + 7}
                  fill="none"
                  stroke="#facc15"
                  strokeWidth={3}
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
                  stroke={isSelected ? '#facc15' : meta.border}
                  strokeWidth={2.5}
                />
              ) : node.type === 'ferry' ? (
                <polygon
                  points={`${node.x},${node.y - r} ${node.x + r},${node.y} ${node.x},${node.y + r} ${node.x - r},${node.y}`}
                  fill={meta.bg}
                  stroke={isSelected ? '#facc15' : '#38bdf8'}
                  strokeWidth={2.5}
                />
              ) : (
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={r}
                  fill={meta.bg}
                  stroke={isSelected ? '#facc15' : meta.border}
                  strokeWidth={node.tier === 'capital' ? 3.5 : 2.5}
                />
              )}

              {/* Faction Tag */}
              <text
                x={node.x}
                y={node.y + 4}
                textAnchor="middle"
                fill={meta.color}
                fontSize={node.tier === 'capital' ? 13 : 11}
                fontWeight="bold"
              >
                {meta.name}
              </text>

              {/* City Name */}
              <text
                x={node.x}
                y={node.y + r + 14}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="12"
                fontWeight="600"
              >
                {node.name}
              </text>

              {/* Troop / Preset indicator */}
              <text
                x={node.x}
                y={node.y - r - 6}
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="10"
              >
                {node.owner === playerFaction && node.defensePreset.generalIds.length > 0 ? '🛡' : ''}
                {node.owner === playerFaction || node.scoutedUntilTurn ? `${totalGarrison}兵` : ''}
                {node.hasEmperor ? ' 👑獻' : ''}
                {node.isCapitalTarget ? ' ★皇' : ''}
                {node.hasTreasureBox ? ' 🎁寶' : ''}
                {isBounty ? ' 🎯懸賞' : ''}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
