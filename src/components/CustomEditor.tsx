// 第七輪：自創編輯器——自創武將（五維／事蹟／代表色）＋自訂地圖（每座城的歸屬）。
// 純表單＋回呼，存檔由父層處理；勢力代碼沿用全專案的 wei/shu/wu/qun/nanman/neutral。
import React, { useMemo, useState } from 'react';

export interface CustomEditorProps {
  nodes: { id: string; name: string; owner: string }[];
  onSaveGeneral: (input: {
    name: string;
    faction: string;
    wu: number;
    tong: number;
    zhi: number;
    zheng: number;
    mei: number;
    deed: string;
    color: string;
  }) => void;
  onSaveMap: (input: { name: string; owners: Record<string, string> }) => void;
  onClose: () => void;
}

const FACTIONS: { id: string; name: string }[] = [
  { id: 'wei', name: '魏' },
  { id: 'shu', name: '蜀' },
  { id: 'wu', name: '吳' },
  { id: 'qun', name: '群' },
  { id: 'nanman', name: '南蠻' },
];

const OWNER_OPTIONS: { id: string; name: string }[] = [...FACTIONS, { id: 'neutral', name: '中立' }];

const STAT_FIELDS = [
  { key: 'wu', label: '武力' },
  { key: 'tong', label: '統率' },
  { key: 'zhi', label: '智力' },
  { key: 'zheng', label: '政治' },
  { key: 'mei', label: '魅力' },
] as const;

type StatKey = (typeof STAT_FIELDS)[number]['key'];

export function CustomEditor(props: CustomEditorProps) {
  const { nodes, onSaveGeneral, onSaveMap, onClose } = props;

  // 自創武將
  const [gName, setGName] = useState('');
  const [gFaction, setGFaction] = useState('shu');
  const [stats, setStats] = useState<Record<StatKey, number>>({ wu: 70, tong: 70, zhi: 70, zheng: 60, mei: 60 });
  const [deed, setDeed] = useState('');
  const [color, setColor] = useState('#b8332a');
  const [generalError, setGeneralError] = useState('');
  const [generalSaved, setGeneralSaved] = useState('');

  // 地圖編輯器
  const [mapName, setMapName] = useState('');
  const [owners, setOwners] = useState<Record<string, string>>(() =>
    Object.fromEntries(nodes.map((n) => [n.id, n.owner || 'neutral']))
  );
  const [mapError, setMapError] = useState('');
  const [mapSaved, setMapSaved] = useState('');

  const totalStats = useMemo(() => STAT_FIELDS.reduce((sum, f) => sum + stats[f.key], 0), [stats]);

  const saveGeneral = () => {
    const name = gName.trim();
    if (!name) {
      setGeneralSaved('');
      setGeneralError('武將名字不可空白，請先輸入名字。');
      return;
    }
    setGeneralError('');
    onSaveGeneral({
      name,
      faction: gFaction,
      wu: stats.wu,
      tong: stats.tong,
      zhi: stats.zhi,
      zheng: stats.zheng,
      mei: stats.mei,
      deed: deed.trim(),
      color,
    });
    setGeneralSaved(`已送出自創武將「${name}」，可以再創一位，或關閉編輯器。`);
  };

  const saveMap = () => {
    const name = mapName.trim();
    if (!name) {
      setMapSaved('');
      setMapError('地圖名字不可空白，請先輸入地圖名。');
      return;
    }
    if (nodes.length === 0) {
      setMapSaved('');
      setMapError('目前沒有城池可以編輯。');
      return;
    }
    setMapError('');
    // 只送目前 nodes 裡的城，避免送出已不存在的 id
    const clean: Record<string, string> = {};
    for (const n of nodes) clean[n.id] = owners[n.id] ?? n.owner ?? 'neutral';
    onSaveMap({ name, owners: clean });
    setMapSaved(`已送出自訂地圖「${name}」（${nodes.length} 座城）。`);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card wide custom-editor-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>🛠 自創編輯器</h3>
          <button className="btn-mini touch-target" onClick={onClose}>
            關閉
          </button>
        </div>

        <div className="custom-editor-grid">
          {/* 自創武將 */}
          <div className="sub-box custom-editor-section">
            <div className="sub-title">⚔ 自創武將</div>
            <div className="custom-editor-preview-row">
              <div
                className="custom-editor-avatar"
                style={{ background: color }}
                aria-label={gName.trim() ? `${gName.trim()} 的頭像預覽` : '頭像預覽'}
              >
                {gName.trim().slice(0, 1) || '？'}
              </div>
              <div>
                <strong>{gName.trim() || '（尚未命名）'}</strong>
                <div className="unit-stats">
                  {FACTIONS.find((f) => f.id === gFaction)?.name}｜五維總和 {totalStats}
                </div>
                <div className="unit-stats">
                  武{stats.wu} 統{stats.tong} 智{stats.zhi} 政{stats.zheng} 魅{stats.mei}
                </div>
              </div>
            </div>

            <div className="form-compact custom-editor-form">
              <label>
                武將名字（必填）
                <input
                  className="touch-target"
                  value={gName}
                  maxLength={12}
                  placeholder="例如：趙小雲"
                  onChange={(e) => setGName(e.target.value)}
                />
              </label>
              <label>
                所屬勢力
                <select className="touch-target" value={gFaction} onChange={(e) => setGFaction(e.target.value)}>
                  {FACTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
              {STAT_FIELDS.map((f) => (
                <label key={f.key} className="custom-editor-stat">
                  <span>
                    {f.label}：<strong>{stats[f.key]}</strong>（25–100）
                  </span>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={1}
                    value={stats[f.key]}
                    aria-label={f.label}
                    onChange={(e) => setStats((s) => ({ ...s, [f.key]: Number(e.target.value) }))}
                  />
                </label>
              ))}
              <label>
                英勇事蹟
                <input
                  className="touch-target"
                  value={deed}
                  maxLength={120}
                  placeholder="例如：單騎救主，七進七出。"
                  onChange={(e) => setDeed(e.target.value)}
                />
              </label>
              <label>
                代表顏色
                <span className="custom-editor-color-row">
                  <input type="color" value={color} aria-label="代表顏色" onChange={(e) => setColor(e.target.value)} />
                  <span className="hint-text">{color}</span>
                </span>
              </label>
            </div>

            {generalError && <div className="custom-editor-error">{generalError}</div>}
            {generalSaved && <div className="custom-editor-ok">{generalSaved}</div>}
            <button className="btn-primary btn-sm touch-target" style={{ marginTop: 8 }} onClick={saveGeneral}>
              💾 儲存武將
            </button>
          </div>

          {/* 地圖編輯器 */}
          <div className="sub-box custom-editor-section">
            <div className="sub-title">🗺 地圖編輯器</div>
            <div className="form-compact custom-editor-form">
              <label>
                地圖名字（必填）
                <input
                  className="touch-target"
                  value={mapName}
                  maxLength={24}
                  placeholder="例如：三國鼎立・我的版本"
                  onChange={(e) => setMapName(e.target.value)}
                />
              </label>
            </div>
            <div className="hint-text" style={{ margin: '6px 0' }}>
              幫每座城選歸屬勢力（或中立），存檔後就是你的自訂開局。
            </div>
            <div className="unit-list custom-editor-city-list">
              {nodes.length === 0 && <div className="hint-text">目前沒有城池可以編輯。</div>}
              {nodes.map((n) => (
                <div key={n.id} className="unit-row custom-editor-city-row">
                  <strong>{n.name}</strong>
                  <select
                    className="touch-target"
                    value={owners[n.id] ?? n.owner ?? 'neutral'}
                    aria-label={`${n.name} 的歸屬`}
                    onChange={(e) => setOwners((o) => ({ ...o, [n.id]: e.target.value }))}
                  >
                    {OWNER_OPTIONS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {mapError && <div className="custom-editor-error">{mapError}</div>}
            {mapSaved && <div className="custom-editor-ok">{mapSaved}</div>}
            <button className="btn-primary btn-sm touch-target" style={{ marginTop: 8 }} onClick={saveMap}>
              💾 儲存地圖
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CustomEditor;
