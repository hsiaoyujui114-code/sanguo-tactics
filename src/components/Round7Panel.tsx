// 第七輪：城池建設／成就牆／名聲忠誠／糧道／外交／雲端存檔／背景音樂面板。
// 純展示＋回呼，狀態由父層（App）持有；沿用既有 sub-box／unit-row／btn-* 風格。
import React, { useState } from 'react';
import type { FactionId } from '../types/game';

export interface Round7PanelProps {
  buildings: {
    id: string;
    name: string;
    desc: string;
    level: number;
    maxLevel: number;
    costGold: number;
    costFood: number;
    canBuild: boolean;
    reason?: string;
  }[];
  onBuild: (id: string) => void;
  achievements: {
    id: string;
    name: string;
    desc: string;
    progress: number;
    target: number;
    unlocked: boolean;
  }[];
  reputation: number;
  loyaltySummary: { name: string; loyalty: number }[];
  supplyText: string;
  diplomacyText: string;
  // 第八輪：外交先選勢力、顯示成本、確認後才執行
  diplomacyFactions: { id: FactionId; name: string }[];
  tributeCostGold: number;
  marriageCostGold: number;
  allyName: string | null;
  onTribute: (target: FactionId) => void;
  onMarriage: (target: FactionId) => void;
  onBetray: () => void;
  onRequestAllyHelp: () => void;
  cloudStatus: string;
  onCloudUpload: () => void;
  onCloudDownload: () => void;
  bgmOn: boolean;
  bgmAudible?: boolean; // 第九輪：音樂是否真的在響（開關開但被自動播放擋住時為 false）
  onToggleBgm: () => void;
}

export function Round7Panel(props: Round7PanelProps) {
  const {
    buildings,
    onBuild,
    achievements,
    reputation,
    loyaltySummary,
    supplyText,
    diplomacyText,
    diplomacyFactions,
    tributeCostGold,
    marriageCostGold,
    allyName,
    onTribute,
    onMarriage,
    onBetray,
    onRequestAllyHelp,
    cloudStatus,
    onCloudUpload,
    onCloudDownload,
    bgmOn,
    bgmAudible,
    onToggleBgm,
  } = props;
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const [dipTarget, setDipTarget] = useState<FactionId | ''>('');
  const [pendingDip, setPendingDip] = useState<'tribute' | 'marriage' | 'betray' | null>(null);
  const effectiveDipTarget: FactionId | '' =
    dipTarget && diplomacyFactions.some((f) => f.id === dipTarget) ? dipTarget : diplomacyFactions[0]?.id ?? '';
  const dipTargetName = diplomacyFactions.find((f) => f.id === effectiveDipTarget)?.name ?? '';

  return (
    <div className="panel-stack round7-panel">
      {/* 城池建設 */}
      <div className="sub-box round7-section">
        <div className="sub-title">🏯 城池建設</div>
        <div className="unit-list">
          {buildings.length === 0 && <div className="hint-text">目前沒有可建設的建築。</div>}
          {buildings.map((b) => {
            const maxed = b.level >= b.maxLevel;
            const disabled = !b.canBuild || maxed;
            const reason = maxed ? '已達最高等級' : b.reason;
            return (
              <div key={b.id} className="unit-row round7-building-row">
                <div>
                  <strong>
                    {b.name}{' '}
                    <span className="round7-level">
                      Lv.{b.level}／{b.maxLevel}
                    </span>
                  </strong>
                  <div className="unit-stats">{b.desc}</div>
                  <div className="unit-stats">
                    {maxed ? '已滿級' : `花費：${b.costGold} 金／${b.costFood} 糧`}
                    {disabled && reason ? `｜${reason}` : ''}
                  </div>
                  <div className="round7-pips" aria-hidden="true">
                    {Array.from({ length: b.maxLevel }, (_, i) => (
                      <span key={i} className={i < b.level ? 'round7-pip on' : 'round7-pip'} />
                    ))}
                  </div>
                </div>
                <button
                  className="btn-primary btn-sm touch-target"
                  disabled={disabled}
                  title={disabled ? reason : undefined}
                  onClick={() => onBuild(b.id)}
                >
                  {maxed ? '滿級' : b.level === 0 ? '建設' : '升級'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 成就牆 */}
      <div className="sub-box round7-section">
        <div className="row-between">
          <div className="sub-title">🏅 成就牆</div>
          <span className="hint-text">
            已解鎖 {unlockedCount}／{achievements.length}
          </span>
        </div>
        <div className="round7-ach-grid">
          {achievements.length === 0 && <div className="hint-text">還沒有成就資料。</div>}
          {achievements.map((a) => {
            const pct = a.target > 0 ? Math.min(100, Math.round((a.progress / a.target) * 100)) : 0;
            return (
              <div key={a.id} className={a.unlocked ? 'round7-ach unlocked' : 'round7-ach'}>
                <div className="row-between">
                  <strong>
                    {a.unlocked ? '🏆 ' : '🔒 '}
                    {a.name}
                  </strong>
                  <span className="hint-text">
                    {Math.min(a.progress, a.target)}／{a.target}
                  </span>
                </div>
                <div className="unit-stats">{a.desc}</div>
                <div className="round7-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="round7-progress-fill" style={{ width: `${a.unlocked ? 100 : pct}%` }} />
                </div>
                <div className="hint-text">{a.unlocked ? '已解鎖' : `進度 ${pct}%`}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 名聲與忠誠 */}
      <div className="sub-box round7-section">
        <div className="sub-title">⭐ 名聲與忠誠</div>
        <div className="stat-pills">
          <span>名聲 {reputation}</span>
        </div>
        <div className="unit-list">
          {loyaltySummary.length === 0 && <div className="hint-text">目前沒有武將忠誠資料。</div>}
          {loyaltySummary.map((g, i) => (
            <div key={`${g.name}-${i}`} className="unit-row round7-loyalty-row">
              <strong>{g.name}</strong>
              <span className={g.loyalty < 40 ? 'round7-loyalty low' : 'round7-loyalty'}>
                忠誠 {g.loyalty}
                {g.loyalty < 40 ? '（有叛逃風險）' : ''}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 糧道狀態 */}
      <div className="sub-box round7-section">
        <div className="sub-title">🌾 糧道狀態</div>
        <div className="round7-text">{supplyText || '糧道暢通，暫無異常。'}</div>
      </div>

      {/* 外交 */}
      <div className="sub-box round7-section">
        <div className="sub-title">🤝 外交</div>
        <div className="round7-text" style={{ marginBottom: 8 }}>
          {diplomacyText || '目前沒有外交訊息。'}
        </div>
        <label className="hint-text">
          外交對象：
          <select
            value={effectiveDipTarget}
            onChange={(e) => { setDipTarget(e.target.value as FactionId); setPendingDip(null); }}
            aria-label="外交對象勢力"
          >
            {diplomacyFactions.length === 0 && <option value="">（無其他勢力）</option>}
            {diplomacyFactions.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </label>
        <div className="btn-wrap" style={{ marginTop: 6 }}>
          <button className="btn-secondary btn-sm touch-target" disabled={!effectiveDipTarget} onClick={() => setPendingDip('tribute')}>
            💰 進貢（{tributeCostGold} 金）
          </button>
          <button className="btn-secondary btn-sm touch-target" disabled={!effectiveDipTarget} onClick={() => setPendingDip('marriage')}>
            💍 聯姻（聘禮 {marriageCostGold} 金）
          </button>
          <button className="btn-secondary btn-sm touch-target" onClick={onRequestAllyHelp}>
            📯 請求盟友出兵
          </button>
          <button className="btn-danger btn-sm touch-target" disabled={!allyName} title={allyName ? undefined : '目前沒有真盟友（停戰不算盟約），不能背叛'} onClick={() => setPendingDip('betray')}>
            🗡 背叛盟友{allyName ? `（${allyName}）` : '（無盟友）'}
          </button>
        </div>
        {pendingDip && (
          <div className="round7-text" style={{ marginTop: 8 }} role="alert">
            {pendingDip === 'tribute' && `確定向 ${dipTargetName} 進貢 ${tributeCostGold} 金、消耗 1 政令，換停戰 3 回合、名聲 +5？`}
            {pendingDip === 'marriage' && `確定與 ${dipTargetName} 聯姻，付聘禮 ${marriageCostGold} 金、消耗 1 政令，結盟 10 回合、名聲 +10、忠誠 +5？`}
            {pendingDip === 'betray' && `確定背叛 ${allyName}？盟約立刻破裂，名聲 -30、全軍忠誠 -5、消耗 1 政令，對方很可能出兵報復。`}
            <div className="btn-wrap" style={{ marginTop: 6 }}>
              <button
                className="btn-danger btn-sm touch-target"
                onClick={() => {
                  if (pendingDip === 'tribute' && effectiveDipTarget) onTribute(effectiveDipTarget);
                  if (pendingDip === 'marriage' && effectiveDipTarget) onMarriage(effectiveDipTarget);
                  if (pendingDip === 'betray') onBetray();
                  setPendingDip(null);
                }}
              >
                確定執行
              </button>
              <button className="btn-secondary btn-sm touch-target" onClick={() => setPendingDip(null)}>
                取消
              </button>
            </div>
          </div>
        )}
        {!allyName && (
          <div className="hint-text" style={{ marginTop: 6 }}>
            目前沒有真盟友（停戰不算盟約），「背叛盟友」不能按；先結盟或聯姻才有盟友可背叛。
          </div>
        )}
        <div className="hint-text" style={{ marginTop: 6 }}>
          進貢可改善關係；聯姻可結成穩固盟約；請求盟友出兵需要先有盟約。背叛後果嚴重：名聲大跌、盟約破裂，
          被背叛的一方很可能立刻出兵報復，其他勢力也會更不信任你。
        </div>
      </div>

      {/* 雲端存檔 */}
      <div className="sub-box round7-section">
        <div className="sub-title">☁️ 雲端存檔</div>
        <div className="round7-text" style={{ marginBottom: 8 }}>
          {cloudStatus || '尚未同步。'}
        </div>
        <div className="btn-wrap">
          <button className="btn-primary btn-sm touch-target" onClick={onCloudUpload}>
            ⬆ 上傳到雲端
          </button>
          <button className="btn-secondary btn-sm touch-target" onClick={onCloudDownload}>
            ⬇ 從雲端下載
          </button>
        </div>
        <div className="hint-text" style={{ marginTop: 6 }}>
          上傳會覆蓋雲端上的存檔；下載會用雲端存檔覆蓋目前進度，下載前請先確認。
        </div>
      </div>

      {/* 背景音樂 */}
      <div className="sub-box round7-section">
        <div className="row-between">
          <div>
            <div className="sub-title">🎵 背景音樂</div>
            <div className="hint-text">
              本地生成的循環旋律，不用下載音檔；開關會記在這台裝置上。
              {bgmOn && !bgmAudible ? ' 音樂已開啟，點一下畫面任何地方就會開始播放（瀏覽器擋自動播放）。' : ''}
            </div>
          </div>
          <button
            className={bgmOn ? 'btn-primary btn-sm touch-target' : 'btn-secondary btn-sm touch-target'}
            aria-pressed={bgmOn}
            onClick={onToggleBgm}
          >
            {bgmOn ? (bgmAudible ? '🔊 播放中（點我關閉）' : '🔊 已開啟・點畫面啟用（點我關閉）') : '🔇 已關閉（點我開啟）'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default Round7Panel;
