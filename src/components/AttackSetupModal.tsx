// 第十輪進攻選擇畫面（Alan 2026-12-14）：
// 按「我要進攻」後先出現這張：勾選多位大將，每位自己選兵種、自己選派多少兵，
// 顯示總兵力與攻防預估；按「進攻○○」才進戰鬥，戰場單位與選擇一一對應。
import React, { useMemo, useState } from 'react';
import { getCommandCap } from '../data/generals';
import { FACTION_META } from '../data/maps';
import { FORMATIONS, UNIT_MAP } from '../data/units';
import {
  attackGeneralBlockReason,
  ATTACK_RESERVE_TROOPS,
  buildDispatchWithReserveAssignments,
  findAttackPath,
  MAX_ATTACK_GENERALS,
  MIN_ASSIGNMENT_TROOPS,
  validateAttackAssignments,
  type AttackAssignment,
} from '../utils/attackSetup';
import { formatTroops, formatTroopsWithUnit } from '../utils/format';
import type { FormationId, General, MapNode } from '../types/game';
import { GeneralAvatar } from './GeneralAvatar';
import { SIEGE_ENGINES, SHIP_TYPES } from '../data/round11';

interface AttackSetupModalProps {
  origin: MapNode;
  target: MapNode;
  generals: General[]; // 玩家擁有的武將（含不能選的，要顯示原因）
  allGenerals?: General[]; // 全部武將（含敵方守將）：算目標城防禦力明細用
  nodes: MapNode[];
  troopPool: Record<string, number>;
  initialFormation: FormationId;
  onCancel: () => void;
  onConfirm: (assignments: AttackAssignment[], formation: FormationId, bypassPass: boolean, extras?: { siegeEngineId?: string; shipTypeId?: string }) => void;
}

export const AttackSetupModal: React.FC<AttackSetupModalProps> = ({
  origin,
  target,
  generals,
  allGenerals,
  nodes,
  troopPool,
  initialFormation,
  onCancel,
  onConfirm,
}) => {
  const [assignments, setAssignments] = useState<AttackAssignment[]>([]);
  const [formation, setFormation] = useState<FormationId>(initialFormation);
  const [bypassPass, setBypassPass] = useState(false);
  const [siegeEngineId, setSiegeEngineId] = useState(''); // 第十一輪攻城器械（選填，建造費進攻時扣）
  const [shipTypeId, setShipTypeId] = useState(''); // 第十一輪船種（水戰選填）
  const [dispatchNotice, setDispatchNotice] = useState('');

  const availableUnits = useMemo(
    () =>
      Object.entries(origin.garrisonTroops)
        .filter(([, cnt]) => cnt > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([unitId, cnt]) => ({ unitId, garrison: cnt, pool: troopPool[unitId] || 0 })),
    [origin.garrisonTroops, troopPool]
  );

  const validation = useMemo(
    () =>
      validateAttackAssignments({
        assignments,
        origin,
        target,
        generals,
        allGenerals,
        nodes,
        troopPool,
      }),
    [assignments, origin, target, generals, allGenerals, nodes, troopPool]
  );

  const toggleGeneral = (general: General, checked: boolean) => {
    if (!checked) {
      setAssignments((prev) => prev.filter((a) => a.generalId !== general.id));
      return;
    }
    if (assignments.length >= MAX_ATTACK_GENERALS) return;
    // 預設派城內最多的兵種、10000 兵（不超過統兵上限與該兵種剩餘可用量）
    const usedByUnit = (unitId: string) =>
      assignments.filter((a) => a.unitId === unitId).reduce((s, a) => s + a.troops, 0);
    const pick =
      availableUnits.find(
        (u) => Math.min(u.garrison, u.pool) - usedByUnit(u.unitId) >= MIN_ASSIGNMENT_TROOPS
      ) ?? availableUnits[0];
    if (!pick) return;
    const remaining = Math.min(pick.garrison, pick.pool) - usedByUnit(pick.unitId);
    const troops = Math.max(
      MIN_ASSIGNMENT_TROOPS,
      Math.min(10000, getCommandCap(general), remaining)
    );
    setAssignments((prev) => [...prev, { generalId: general.id, unitId: pick.unitId, troops }]);
  };

  // 第十三輪：一鍵派兵進攻（留守版）＋路線顯示。主城 9 萬按下去派 6 萬、
  // 留 3 萬守城，不派成空城（Alan：進攻五萬人，守城也要人）。
  const fullDispatch = useMemo(
    () => buildDispatchWithReserveAssignments({ origin, generals, nodes, troopPool }),
    [origin, generals, nodes, troopPool]
  );
  const fullDispatchTotal = fullDispatch.reduce((sum, a) => sum + a.troops, 0);
  const originGarrisonTotal = Object.values(origin.garrisonTroops).reduce((sum, c) => sum + Math.max(0, c), 0);
  const remainingGarrison = originGarrisonTotal - validation.totalTroops;
  const attackPath = useMemo(
    () => findAttackPath(nodes, origin.id, target.id, origin.owner),
    [nodes, origin, target]
  );
  const routeText = attackPath
    ? attackPath.map((id) => nodes.find((n) => n.id === id)?.name ?? id).join('→')
    : null;

  const updateAssignment = (generalId: string, patch: Partial<AttackAssignment>) => {
    setAssignments((prev) =>
      prev.map((a) => (a.generalId === generalId ? { ...a, ...patch } : a))
    );
  };

  return (
    <div className="modal-overlay attack-setup-overlay" onClick={onCancel}>
      <div className="modal-card wide attack-setup-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            ⚔️ 我要進攻{target.name}（從{origin.name}出發）
          </h3>
          <button className="btn-mini" onClick={onCancel}>
            取消
          </button>
        </div>
        <div className="hint-text">
          {routeText && attackPath && attackPath.length > 2
            ? `路線：${routeText}（${attackPath.length - 1} 格，經我方城池行軍，糧耗照格數算）。`
            : ''}
          {target.name} 現在是{FACTION_META[target.owner].name}的城，守軍約{' '}
          {formatTroopsWithUnit(validation.targetGarrisonTroops)}，城門 {target.gateHp}／城牆{' '}
          {target.wallHp}。先選大將和部隊，選好按「進攻{target.name}」才開打；
          戰場上的單位就是你選的大將、兵種和兵力，不會自動平分或換兵種。
        </div>

        <div className="section-label" style={{ marginTop: 10 }}>
          1. 勾選出征大將（最多 {MAX_ATTACK_GENERALS} 位，已選 {assignments.length} 位）
        </div>
        <div className="btn-wrap" style={{ marginBottom: 8 }}>
          <button
            className="btn-danger btn-sm"
            disabled={fullDispatchTotal === 0}
            onClick={() => { setAssignments(fullDispatch); setDispatchNotice(`已一鍵填好：派 ${fullDispatch.length} 位大將共 ${formatTroopsWithUnit(fullDispatchTotal)}，城裡留守 ${formatTroopsWithUnit(Math.max(0, originGarrisonTotal - fullDispatchTotal))}。這一步還沒開打，請再按下方「進攻${target.name}」。`); }}
            title="照兵種分配給駐城大將，城裡留 3 萬守城，不超過統兵上限與總兵池"
          >
            ⚔ 一鍵填好兵力（派 {formatTroopsWithUnit(fullDispatchTotal)}・留守 {formatTroopsWithUnit(Math.min(ATTACK_RESERVE_TROOPS, originGarrisonTotal))}）
          </button>
          <span className="hint-text">
{origin.name}守軍 {formatTroopsWithUnit(originGarrisonTotal)}；一鍵會盡量讓駐城大將都出征（最多 5 位，兵種不夠會拆同一兵種分給兩位），填好後還要再按下方「進攻{target.name}」才開打。也可以自己勾大將慢慢選。
          </span>
        </div>
        {dispatchNotice && <div className="hint-text" role="status">✅ {dispatchNotice}</div>}
        <div className="attack-general-list">
          {generals.map((g) => {
            const blocked = attackGeneralBlockReason(g, origin, nodes);
            const assignment = assignments.find((a) => a.generalId === g.id);
            const checked = Boolean(assignment);
            const cap = getCommandCap(g);
            return (
              <div key={g.id} className={`attack-general-row ${checked ? 'selected' : ''}`}>
                <label className="check-item">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={Boolean(blocked) || (!checked && assignments.length >= MAX_ATTACK_GENERALS)}
                    onChange={(e) => toggleGeneral(g, e.target.checked)}
                  />
                  <GeneralAvatar
                    generalId={g.id}
                    name={g.name}
                    faction={g.faction}
                    primaryStat={g.primaryStat}
                    size={34}
                  />
                  <span>
                    <strong>{g.name}</strong>（Lv.{g.level} 武{g.stats.wu} 統{g.stats.tong} 體
                    {g.stamina}，統兵上限 {formatTroops(cap)}）
                    {blocked ? <span className="hint-text">（{blocked}）</span> : null}
                  </span>
                </label>
                {assignment && (
                  <div className="attack-assignment-controls">
                    <label>
                      部隊兵種
                      <select
                        aria-label={`${g.name}部隊兵種`}
                        value={assignment.unitId}
                        onChange={(e) => updateAssignment(g.id, { unitId: e.target.value })}
                      >
                        {availableUnits.map((u) => (
                          <option key={u.unitId} value={u.unitId}>
                            {UNIT_MAP[u.unitId]?.name}（城內 {formatTroops(u.garrison)}／總池{' '}
                            {formatTroops(u.pool)}）
                          </option>
                        ))}
                        {availableUnits.length === 0 && <option value="">城內無兵可派</option>}
                      </select>
                    </label>
                    <label>
                      副將（戰鬥攻+，可不配）
                      <select aria-label={`${g.name}副將`} value={assignment.deputyGeneralId || ''} onChange={(e) => updateAssignment(g.id, { deputyGeneralId: e.target.value || undefined })}>
                        <option value="">不配副將</option>
                        {generals.filter((d) => d.id !== g.id && !assignments.some((a) => a.generalId === d.id) && !attackGeneralBlockReason(d, origin, nodes)).map((d) => (
                          <option key={d.id} value={d.id}>{d.name}（武{d.stats.wu} 統{d.stats.tong}）</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      副兵裝（戰場可切換）
                      <select aria-label={`${g.name}副兵裝`} value={assignment.altUnitId || ''} onChange={(e) => updateAssignment(g.id, { altUnitId: e.target.value || undefined })}>
                        <option value="">不帶副兵裝</option>
                        {availableUnits.filter((u) => u.unitId !== assignment.unitId).map((u) => (
                          <option key={u.unitId} value={u.unitId}>{UNIT_MAP[u.unitId]?.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      派多少兵：{formatTroopsWithUnit(assignment.troops)}
                      <input
                        aria-label={`${g.name}派兵數量`}
                        type="range"
                        min={MIN_ASSIGNMENT_TROOPS}
                        max={Math.max(MIN_ASSIGNMENT_TROOPS, cap)}
                        step={500}
                        value={Math.min(assignment.troops, Math.max(MIN_ASSIGNMENT_TROOPS, cap))}
                        onChange={(e) =>
                          updateAssignment(g.id, { troops: Number(e.target.value) })
                        }
                      />
                      <input
                        aria-label={`${g.name}派兵數量輸入`}
                        type="number"
                        min={MIN_ASSIGNMENT_TROOPS}
                        step={500}
                        value={assignment.troops}
                        onChange={(e) =>
                          updateAssignment(g.id, { troops: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
          {generals.length === 0 && <div className="hint-text">你還沒有武將。</div>}
          {availableUnits.length === 0 && (
            <div className="hint-text">{origin.name}城內無兵可派，請先徵兵或調兵入城。</div>
          )}
        </div>

        <div className="section-label" style={{ marginTop: 10 }}>
          2. 陣型與預估
        </div>
        <div className="btn-wrap">
          <label>
            行軍陣型
            <select
              aria-label="行軍陣型"
              value={formation}
              onChange={(e) => setFormation(e.target.value as FormationId)}
            >
              {(Object.keys(FORMATIONS) as FormationId[]).map((fid) => {
                const zhiReq = FORMATIONS[fid].zhiReq;
                const locked =
                  zhiReq !== undefined &&
                  (assignments.length === 0 ||
                    assignments.some(
                      (a) => (generals.find((g) => g.id === a.generalId)?.stats.zhi ?? 0) < zhiReq
                    ));
                return (
                  <option key={fid} value={fid} disabled={locked}>
                    {FORMATIONS[fid].name}（{FORMATIONS[fid].desc}）{locked ? '（參戰武將智力未達）' : ''}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            攻城器械（選填）
            <select aria-label="攻城器械" value={siegeEngineId} onChange={(e) => setSiegeEngineId(e.target.value)}>
              <option value="">不帶器械</option>
              {SIEGE_ENGINES.map((e) => (<option key={e.id} value={e.id}>{e.name}（{e.costGold} 金｜{e.desc}）</option>))}
            </select>
          </label>
          <label>
            船種（水戰選填）
            <select aria-label="船種" value={shipTypeId} onChange={(e) => setShipTypeId(e.target.value)}>
              <option value="">一般船隊</option>
              {SHIP_TYPES.map((s) => (<option key={s.id} value={s.id}>{s.name}（{s.desc}）</option>))}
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
        <div className="sub-box" style={{ marginTop: 8 }}>
          <div>
            總兵力 <strong>{formatTroopsWithUnit(validation.totalTroops)}</strong>
            {Object.entries(validation.troopsByUnit).map(([unitId, sum]) => (
              <span key={unitId}>
                {' '}｜{UNIT_MAP[unitId]?.name} {formatTroopsWithUnit(sum)}（城內上限{' '}
                {formatTroops(origin.garrisonTroops[unitId] || 0)}／總池上限{' '}
                {formatTroops(troopPool[unitId] || 0)}）
              </span>
            ))}
          </div>
          <div>
            攻防預估：我方攻擊力 <strong>{validation.attackScore}</strong> vs {target.name}
            防禦力 <strong>{validation.defenseScore}</strong>（守軍{' '}
            {formatTroopsWithUnit(validation.targetGarrisonTroops)}
            {validation.defenseBreakdown.siegeMult > 1
              ? `，含城防 ×${validation.defenseBreakdown.siegeMult}`
              : ''}
            ）
          </div>
          <div>
            派兵後{origin.name}城內剩守軍{' '}
            <strong>{formatTroopsWithUnit(Math.max(0, remainingGarrison))}</strong>
            {remainingGarrison < 20000 && validation.totalTroops > 0 ? (
              <span className="attack-error"> ⚠️ 守城兵力偏少（不到 2 萬），小心被反攻空城！</span>
            ) : validation.totalTroops > 0 ? (
              <span className="hint-text">（守城夠人）</span>
            ) : null}
          </div>
          <div className="hint-text">{validation.estimateLabel}</div>
          <details>
            <summary className="hint-text">防禦力明細（與進戰鬥後全體攻擊預覽同一公式）</summary>
            {validation.defenseBreakdown.noteLines.map((line) => (
              <div key={line} className="hint-text">
                {line}
              </div>
            ))}
          </details>
          {validation.errors.map((err) => (
            <div key={err} className="hint-text attack-error">
              ⚠️ {err}
            </div>
          ))}
        </div>

        <div className="modal-footer">
          <button className="btn-secondary" onClick={onCancel}>
            先不打
          </button>
          <button
            className="btn-danger"
            disabled={!validation.ok}
            title={validation.ok ? undefined : validation.errors[0]}
            onClick={() => onConfirm(assignments, formation, bypassPass, { siegeEngineId: siegeEngineId || undefined, shipTypeId: shipTypeId || undefined })}
          >
            進攻{target.name}
          </button>
        </div>
      </div>
    </div>
  );
};
