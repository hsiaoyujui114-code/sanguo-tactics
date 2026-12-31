import React, { useMemo, useState } from 'react';
import { getGeneralDeed } from '../data/deeds';
import { GeneralAvatar } from './GeneralAvatar';
import { TutorialModal } from './TutorialModal';
import { HowToPlayModal } from './HowToPlayModal';
import { OnboardingModal } from './OnboardingModal';
import { BEGINNER_PRESET, DIFFICULTY_GUIDE, markOnboardingSeen, shouldShowOnboarding } from '../utils/onboarding';
import { CustomEditor } from './CustomEditor';
import { DIFFICULTIES, SCENARIOS } from '../data/round7';
import { createMapNodes } from '../data/maps';
import { loadCustomGeneral, loadCustomMap, saveCustomGeneral, saveCustomMap } from '../utils/round7';
import { cloudStatusText } from '../utils/cloudSave';
import { SettingsPanel } from './SettingsPanel';
import { QuickPlayModal } from './QuickPlayModal';
import { Round19Panel } from './Round19Panel';
import { loadProfile, type CustomBattleMap } from '../utils/round19';
import { defaultQuickLoadout } from '../utils/round18';
import { loadUiSettings, saveUiSettings, applyUiSettings, type UiSettings } from '../utils/uiSettings';
import { leaderboardModeLabel, listCloudScores, listLocalScores, type LeaderboardEntry } from '../utils/leaderboard';
import { cfListRecords, cfRegisterPlayer } from '../utils/cloudflareLeaderboard';
import { STORY_CHAPTERS } from '../data/round11';
import { ARMY_LEVEL_MODES } from '../data/round16';
import { getFactionSeeds } from '../data/generals';
import { STRATAGEMS, STRATAGEM_MAP } from '../data/stratagems';
import {
  BrVictoryRule,
  FactionId,
  GameMode,
  QuickMapPreset,
  QuickVictoryRule,
  RoomConfig,
  ArmyLevelMode,
  Difficulty,
  ScenarioId,
} from '../types/game';

interface LobbyProps {
  onStartGame: (config: RoomConfig) => void;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

const RECOMMENDED_5: Record<Exclude<FactionId, 'neutral'>, string[]> = {
  wei: ['caocao', 'simayi', 'zhangliao', 'guojia', 'xuchu'],
  shu: ['liubei', 'zhugeliang', 'guanyu', 'zhangfei', 'zhaoyun'],
  wu: ['sunquan', 'zhouyu', 'luxun', 'ganning', 'taishici'],
  qun: ['lvbu', 'diaochan', 'jiaxu', 'zhangjiao', 'gaoshun'],
  // 南蠻：取該勢力武將前 5 名作推薦（資料組把孟獲、祝融改歸南蠻後自動帶入）
  nanman: getFactionSeeds('nanman').slice(0, 5).map((g) => g.id),
};

const FACTION_DESC: Record<
  Exclude<FactionId, 'neutral'>,
  { name: string; motto: string }
> = {
  wei: { name: '曹魏', motto: '挾天子・虎豹騎・鬼才謀臣' },
  shu: { name: '蜀漢', motto: '五虎上將・臥龍鳳雛・連弩飛軍' },
  wu: { name: '東吳', motto: '四都督火攻・錦帆水軍・江東猛虎' },
  qun: { name: '群雄', motto: '飛將呂布・西涼鐵騎・太平天雷' },
  nanman: { name: '南蠻', motto: '藤甲兵・南蠻象兵・南中豪傑' },
};

export const Lobby: React.FC<LobbyProps> = ({ onStartGame }) => {
  const [step, setStep] = useState<'welcome' | 'setup'>('welcome');
  const [mode, setMode] = useState<GameMode>('quick');
  const [roomCode, setRoomCode] = useState<string>(generateRoomCode());
  const [playerFaction, setPlayerFaction] = useState<Exclude<FactionId, 'neutral'>>('shu');
  const [selectedGeneralIds, setSelectedGeneralIds] = useState<string[]>(RECOMMENDED_5.shu);
  const [sortBy, setSortBy] = useState<'total' | 'wu' | 'zhi' | 'tong'>('total');
  const [searchText, setSearchText] = useState('');

  // Quick Mode
  const [mapPreset, setMapPreset] = useState<QuickMapPreset>('standard_3k');
  const [fairLevel10, setFairLevel10] = useState<boolean>(false);
  const [quickVictory, setQuickVictory] = useState<QuickVictoryRule>('unify');
  // 第七輪：AI 難度、歷史戰役、自創武將／地圖
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [scenarioId, setScenarioId] = useState<ScenarioId | null>(null);
  const [useCustomMap, setUseCustomMap] = useState(false);
  const [useCustomGeneral, setUseCustomGeneral] = useState(false);
  const [showCustomEditor, setShowCustomEditor] = useState(false);
  const [customNotice, setCustomNotice] = useState('');

  // Battle Royale
  const [maxPlayers, setMaxPlayers] = useState<number>(6);
  const [fillWithAi, setFillWithAi] = useState<boolean>(true);
  const [brVictory, setBrVictory] = useState<BrVictoryRule>('hold_capital_5m');
  const [newbieProtection, setNewbieProtection] = useState<boolean>(true);
  const [bountyEnabled, setBountyEnabled] = useState<boolean>(true);
  // 預設留空＝本機 AI 房間（標籤寫「留空即開 AI 房間」）。
  // 原本預填 ws://localhost:8787，每局開局都去連不存在的伺服器並跳斷線重連 log。
  const [wsUrl, setWsUrl] = useState<string>('');

  // Modals on welcome/setup
  const [showStratagemCodex, setShowStratagemCodex] = useState(false);
  // 第四輪：大廳也能看新手教學
  const [showTutorial, setShowTutorial] = useState(false);
  // 第二十一輪：第一次進遊戲自動跳新手介紹，跳過/看完記住，老玩家不被擋
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => shouldShowOnboarding());
  const [beginnerNotice, setBeginnerNotice] = useState('');
  const closeOnboarding = () => { markOnboardingSeen(); setShowOnboarding(false); };
  const applyBeginnerPreset = () => {
    markOnboardingSeen(); setShowOnboarding(false);
    setDifficulty(BEGINNER_PRESET.difficulty);
    setArmyLevelMode(BEGINNER_PRESET.armyLevelMode);
    setMode('quick');
    if (playerFaction === 'nanman') { setPlayerFaction('shu'); setSelectedGeneralIds(RECOMMENDED_5.shu); }
    setBeginnerNotice(`已套用${BEGINNER_PRESET.label}：選好勢力武將（已幫你選推薦 5 將）按出征就好。`);
    setStep('setup');
  };
  const [showHowTo, setShowHowTo] = useState(false); // 第十輪怎麼玩
  const [storyMode, setStoryMode] = useState(false); // 第十一輪劇情模式
  const [twoPlayerLocal, setTwoPlayerLocal] = useState(false); // 第十四輪雙人同機
  const [armyLevelMode, setArmyLevelMode] = useState<ArmyLevelMode>('original'); // 第十六輪我軍等級
  const [uiSettings, setUiSettings] = useState<UiSettings>(() => loadUiSettings());
  const [showSettings, setShowSettings] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [cloudBoard, setCloudBoard] = useState<LeaderboardEntry[] | null>(null);
  const [cloudBoardNote, setCloudBoardNote] = useState('');
  const [cloudRecordsNote, setCloudRecordsNote] = useState('');
  const openLeaderboard = () => {
    setShowLeaderboard(true);
    void cfRegisterPlayer().then((r) => {
      if (r.ok && typeof r.playerCount === 'number') setCloudBoardNote(`目前共有 ${r.playerCount} 位玩家（同編號只算一次，Cloudflare）。`);
    });
    void listCloudScores(20).then((r) => {
      setCloudBoard(r.ok ? r.entries ?? [] : null);
      if (!r.ok) setCloudBoardNote(r.reason);
    });
    void cfListRecords(10).then((r) => {
      setCloudRecordsNote(r.ok && r.summary
        ? `我的雲端記錄：${r.summary.games} 場，${r.summary.wins} 勝 ${r.summary.losses} 敗 ${r.summary.draws} 平，最高 ${r.summary.bestScore} 分。`
        : r.reason);
    });
  };
  const [showQuickPlay, setShowQuickPlay] = useState(false); // 第十八輪快速遊玩
  const [showRound19, setShowRound19] = useState(false); // 第十九輪中心
  const [showFutureNotice, setShowFutureNotice] = useState<'quests' | null>(null);

  const factionGenerals = useMemo(() => {
    const list = getFactionSeeds(playerFaction).filter(
      (g) => !searchText.trim() || g.name.includes(searchText.trim()) || g.title.includes(searchText.trim())
    );
    return [...list].sort((a, b) => {
      if (sortBy === 'wu') return b.stats.wu - a.stats.wu;
      if (sortBy === 'zhi') return b.stats.zhi - a.stats.zhi;
      if (sortBy === 'tong') return b.stats.tong - a.stats.tong;
      const totA = a.stats.wu + a.stats.tong + a.stats.zhi + a.stats.zheng + a.stats.mei;
      const totB = b.stats.wu + b.stats.tong + b.stats.zhi + b.stats.zheng + b.stats.mei;
      return totB - totA;
    });
  }, [playerFaction, sortBy, searchText]);

  const handleSelectMode = (chosenMode: GameMode) => {
    setMode(chosenMode);
    if (chosenMode === 'battle_royale') {
      setMapPreset('full_13_provinces');
    }
    // 南蠻只在大亂鬥可選；從大亂鬥切回快速遊戲時若正選南蠻，改回蜀漢
    if (chosenMode === 'quick' && playerFaction === 'nanman') {
      setPlayerFaction('shu');
      setSelectedGeneralIds(RECOMMENDED_5.shu);
    }
    setStep('setup');
  };

  const handleSwitchFaction = (f: Exclude<FactionId, 'neutral'>) => {
    setPlayerFaction(f);
    setSelectedGeneralIds(RECOMMENDED_5[f]);
  };

  const toggleGeneral = (id: string) => {
    setSelectedGeneralIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  };

  const handleLaunch = () => {
    // 開始按鈕在未選將時是 disabled，selectedGeneralIds 一定非空，不再留推薦後備分支
    onStartGame({
      roomCode: roomCode.trim().toUpperCase() || generateRoomCode(),
      mode,
      maxPlayers,
      fillWithAi,
      playerFaction,
      selectedGeneralIds,
      fairLevel10,
      mapPreset: mode === 'battle_royale' ? 'full_13_provinces' : mapPreset,
      quickVictory,
      difficulty,
      scenarioId: mode === 'quick' ? scenarioId : null,
      useCustomMap,
      useCustomGeneral,
      brVictory,
      newbieProtection,
      bountyEnabled,
      wsUrl: wsUrl.trim() || undefined,
      storyMode: mode === 'quick' ? storyMode : false,
      twoPlayerLocal,
      armyLevelMode,
    });
  };

  // 第十六輪快速體驗跳關：選一場戰役直接開打，不用先經營大地圖。
  // 第十七輪修復：改以該戰役的建議勢力＋推薦 5 將出戰，目標城才打得到；
  // 舊版用目前勢力（歡迎畫面預設蜀漢）點官渡之戰，官渡不可達就默默改打長安，
  // 城名與劇本目標對不上。按鈕與提示都明寫以哪個勢力出戰。
  const handleQuickExperience = (sc: (typeof SCENARIOS)[number]) => {
    const faction = sc.suggestedFaction as Exclude<FactionId, 'neutral'>;
    onStartGame({
      roomCode: roomCode.trim().toUpperCase() || generateRoomCode(),
      mode: 'quick',
      maxPlayers,
      fillWithAi,
      playerFaction: faction,
      selectedGeneralIds: RECOMMENDED_5[faction],
      fairLevel10,
      mapPreset: sc.mapPreset,
      quickVictory,
      difficulty,
      scenarioId: sc.id,
      useCustomMap: false,
      useCustomGeneral: false,
      brVictory,
      newbieProtection,
      bountyEnabled,
      storyMode: false,
      twoPlayerLocal,
      armyLevelMode,
      quickExperience: true,
    });
  };

  return (
    <div
      className="imperial-screen"
      style={{
        backgroundImage: `linear-gradient(160deg, rgba(24, 17, 11, 0.58) 0%, rgba(20, 14, 9, 0.72) 55%, rgba(16, 11, 7, 0.84) 100%), url(./bg/welcome-bg.jpg)`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
      }}
    >
      {/* Decorative ink-wash mountain & cloud backdrop */}
      <div className="imperial-bg-art" aria-hidden="true" />

      {/* Top Account / Quest Bar (Reserved for Google Login & Quest System) */}
      <div className="welcome-topbar">
        <div className="topbar-brand">
          <span className="seal-stamp">漢</span>
          <span>三國戰棋・純策略沙盤</span>
        </div>
        <div className="topbar-actions">
          <button className="btn-ghost" onClick={() => setShowOnboarding(true)}>
            🌱 新手介紹
          </button>
          <button className="btn-ghost" onClick={() => setShowTutorial(true)}>
            📖 新手教學
          </button>
          <button className="btn-ghost" onClick={() => setShowHowTo(true)}>
            ❓ 怎麼玩
          </button>
          <button className="btn-ghost" onClick={() => setShowSettings(true)}>
            ⚙️ 設定（字體／速度）
          </button>
          <button className="btn-ghost" onClick={openLeaderboard}>
            🏆 排行榜
          </button>
          <button className="btn-ghost" onClick={() => setShowQuickPlay(true)}>
            ⚡ 快速對戰（1對1快速打／2對2）
          </button>
          <button className="btn-ghost" onClick={() => setShowRound19(true)}>
            🌟 養成抽卡中心（每日・好友軍團）
          </button>
          <button className="btn-ghost" onClick={() => setShowStratagemCodex(true)}>
            📜 三國計謀圖鑑（{STRATAGEMS.length} 計）
          </button>
          <button className="btn-ghost" onClick={() => setShowFutureNotice('quests')}>
            📋 任務清單（預留）
          </button>
          <button className="btn-ghost" onClick={() => setShowCustomEditor(true)}>
            ✏️ 自創武將／地圖編輯器
          </button>
          <button className="btn-gold-outline" disabled title={cloudStatusText()}>
            👤 Google 雲端存檔：{cloudStatusText()}
          </button>
        </div>
      </div>

      {/* ===== STEP 1: WELCOME SCREEN ===== */}
      {step === 'welcome' && (
        <div className="welcome-hero">
          <div className="hero-emblem">
            <div className="hero-seal">戰棋</div>
            <h1 className="hero-title">三國戰棋</h1>
            <p className="hero-tagline">稱號：{loadProfile().title}｜
              零劇情・純沙盤策略・92 位三國名將任選 5 大將（含南蠻 5 將，大亂鬥可選）・{STRATAGEMS.length} 種演義奇謀攻伐
            </p>
            <div className="hero-badges">
              <span>🗺 十三州據點連線圖</span>
              <span>♟ 8×8 野戰／10×10 正方形攻城格</span>
              <span>🔥 火攻・水攻・毒煙・萬箭・空城計</span>
              <span>⚔️ 25 種 T1～T3 兵種與經典八陣</span>
            </div>
          </div>

          <div className="welcome-prompt">請選擇遊玩模式，開始點將出征：</div>

          <div className="welcome-mode-cards">
            <button className="hero-mode-card card-quick" onClick={() => handleSelectMode('quick')}>
              <div className="mode-card-tag">回合制・三足鼎立</div>
              <h2>主線統一（經營大地圖）</h2>
              <p>
                每回合 3 點政令點精打細算：徵兵、屯糧、修城、外交挾天子、戰略計謀與正方形棋盤戰術對決。本機單人對戰 2 AI；不同機連線對打請用上方「快速對戰」。
              </p>
              <div className="mode-card-cta">進入選勢力與點將 →</div>
            </button>

            <button className="hero-mode-card card-br" onClick={() => handleSelectMode('battle_royale')}>
              <div className="mode-card-tag">即時無等待・多人房間</div>
              <h2>大亂鬥模式</h2>
              <p>
                輸入 6 碼房間代碼同圖混戰（4～16 人／AI 補滿）！每 5 秒產出資源、即時行軍、自訂城池「自動防禦預案」、遇襲 10 秒手動接管、聚賢閣與點將台。
              </p>
              <div className="mode-card-cta">建立／加入大亂鬥房間 →</div>
            </button>
          </div>
        </div>
      )}

      {step === 'welcome' && (
        <div className="quick-exp-box onboarding-welcome-box">
          <div className="section-heading">🌱 第一次玩？先看新手介紹，或一鍵新手設定</div>
          <div className="btn-wrap">
            <button className="btn-primary" onClick={() => setShowOnboarding(true)}>🌱 新手介紹：如何玩（白話 7 步）</button>
            <button className="btn-warning" onClick={applyBeginnerPreset}>🌱 一鍵新手設定開始（簡單 AI＋我軍等級追上最高）</button>
          </div>
          <div className="hint-text">目標是打下城池統一中原；派兵記得留守，戰場移動完選攻擊／計謀／單挑。太難就先用新手設定，贏幾場再調難。</div>
        </div>
      )}

      {step === 'welcome' && (
        <div className="quick-exp-box">
          <div className="section-heading">⚡ 快速對戰（時間不多打這個：1對1每邊3將／2對2每邊4將）</div>
          <div className="btn-wrap">
            <button className="btn-primary" onClick={() => setShowQuickPlay(true)}>
              ⚡ 快速對戰：選戰場／武將／武器，一頁選完開打
            </button>
          </div>
          <div className="hint-text">攻城／野戰／水戰、地圖大小、回合上限自己選；房間碼邀請朋友在另一台裝置加入，或快速配對，等太久 AI 補位先開打。玩家計數（同編號不重複）與全玩家排行榜走 Cloudflare 已上線；連線對戰後台尚未設定時可先打 AI，不會假裝連線成功。</div>
        </div>
      )}

      {step === 'welcome' && (
        <div className="quick-exp-box">
          <div className="section-heading">⚡ 名戰役跳關（選一場直接開打，不用先經營）</div>
          <div className="form-group">
            <label>我軍等級選擇（敵軍不變）</label>
            <select value={armyLevelMode} onChange={(e) => setArmyLevelMode(e.target.value as ArmyLevelMode)}>
              {ARMY_LEVEL_MODES.map((m) => (<option key={m.id} value={m.id}>{m.name}｜{m.desc}</option>))}
            </select>
          </div>
          <div className="btn-wrap">
            {SCENARIOS.map((sc) => (
              <button key={sc.id} className="btn-warning" onClick={() => handleQuickExperience(sc)} title={`${sc.desc}｜目標：${sc.objective}`}>
                ⚡ 名戰役：{sc.name}（{sc.year}）以{FACTION_DESC[sc.suggestedFaction as Exclude<FactionId, 'neutral'>].name}出戰直接開打
              </button>
            ))}
          </div>
          <div className="hint-text">每場以該戰役的建議勢力與推薦 5 將出戰（例：官渡之戰以曹魏打官渡渡口），一鍵派兵進攻戰役目標城，城裡留守 3 萬；目標城不可達時會明寫改打哪城，不會默默換城。</div>
        </div>
      )}

      {/* ===== STEP 2: SETUP & PICK 5 GENERALS ===== */}
      {step === 'setup' && (
        <div className="setup-container">
          <div className="setup-card">
            <div className="setup-header">
              <div>
                <button className="btn-ghost btn-sm" onClick={() => setStep('welcome')}>
                  ← 返回歡迎畫面
                </button>
                <h2 style={{ margin: '6px 0 2px' }}>
                  {mode === 'quick' ? '主線統一（經營大地圖）｜勢力與點將設定' : '大亂鬥模式｜房間與點將設定'}
                </h2>
                <span className="subtitle">
                  先選擇所屬勢力，再從該勢力全體武將中挑選 <strong>5 名大將</strong> 作為開局主力陣容
                </span>
              </div>
              {beginnerNotice && <div className="hint-text onboarding-notice">{beginnerNotice}</div>}
              <div className="selected-counter">
                已點大將：<strong>{selectedGeneralIds.length} / 5</strong>
              </div>
            </div>

            {/* 1. Faction Selector */}
            <div className="setup-section">
              <div className="section-heading">
                一、選擇勢力（{mode === 'battle_royale' ? '共 92 位三國名將' : '四勢力共 87 將，南蠻 5 將只在大亂鬥可選，總共 92 位'}）
              </div>
              <div className="faction-cards">
                {/* 快速遊戲維持魏蜀吳群；南蠻只在大亂鬥選角出現 */}
                {(mode === 'battle_royale'
                  ? (['shu', 'wei', 'wu', 'qun', 'nanman'] as const)
                  : (['shu', 'wei', 'wu', 'qun'] as const)
                ).map((f) => {
                  const info = FACTION_DESC[f];
                  return (
                    <button
                      key={f}
                      className={`faction-card f-${f} ${playerFaction === f ? 'selected' : ''}`}
                      onClick={() => handleSwitchFaction(f)}
                    >
                      <div className="fc-top">
                        <strong>{info.name}</strong>
                        <span className="badge">{getFactionSeeds(f).length} 將</span>
                      </div>
                      <div className="fc-motto">{info.motto}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Pick 5 Generals from ENTIRE Faction Roster */}
            <div className="setup-section">
              <div className="row-between" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
                <div className="section-heading" style={{ marginBottom: 0 }}>
                  二、從「{FACTION_DESC[playerFaction].name}」全體武將挑選 5 名大將（點擊選取／取消）
                </div>
                <div className="btn-wrap">
                  <input
                    placeholder="搜尋武將姓名或稱號…"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    style={{ width: 155 }}
                  />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'total' | 'wu' | 'zhi' | 'tong')}
                  >
                    <option value="total">依綜合實力</option>
                    <option value="wu">依武力高低</option>
                    <option value="zhi">依智力高低</option>
                    <option value="tong">依統率高低</option>
                  </select>
                  <button
                    className="btn-secondary btn-sm"
                    onClick={() => setSelectedGeneralIds(RECOMMENDED_5[playerFaction])}
                  >
                    一鍵推薦 5 大將
                  </button>
                  <button
                    className="btn-mini"
                    onClick={() => setSelectedGeneralIds([])}
                  >
                    清空
                  </button>
                </div>
              </div>

              {selectedGeneralIds.length >= 5 && <div className="hint-text" role="status">已選滿 5/5，其他武將先灰掉；想換人請先點一位已選武將取消，再選新的。</div>}
              <div className="general-draft-grid">
                {factionGenerals.map((g) => {
                  const picked = selectedGeneralIds.includes(g.id);
                  const disabled = !picked && selectedGeneralIds.length >= 5;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={disabled}
                      className={`draft-card tier-${g.priceTier} ${picked ? 'picked' : ''}`}
                      onClick={() => toggleGeneral(g.id)}
                    >
                      <div className="draft-top">
                        {/* 第五輪：選將就有頭像 */}
                        <GeneralAvatar generalId={g.id} name={g.name} faction={g.faction} primaryStat={g.primaryStat} size={44} />
                        <div>
                          <strong className="draft-name">{g.name}</strong>
                          <span className="draft-title">{g.title}</span>
                        </div>
                        <span className={`tier-pill t-${g.priceTier}`}>
                          {picked ? '✓ 已選' : g.priceTier === 'legend' ? '名將' : g.priceTier === 'elite' ? '精銳' : '良將'}
                        </span>
                      </div>
                      <div className="draft-stats">
                        <span>武<b>{g.stats.wu}</b></span>
                        <span>統<b>{g.stats.tong}</b></span>
                        <span>智<b>{g.stats.zhi}</b></span>
                        <span>政<b>{g.stats.zheng}</b></span>
                        <span>魅<b>{g.stats.mei}</b></span>
                      </div>
                      <div className="draft-deed">🏅 {getGeneralDeed(g.id)}</div>
                      <div className="draft-strats">
                        {(g.defaultStratagems || []).slice(0, 3).map((sid) => (
                          <span key={sid} className="strat-chip">
                            {STRATAGEM_MAP[sid]?.name || sid}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Battle / Room Settings */}
            <div className="setup-section">
              <div className="section-heading">三、戰局規則與房間設定</div>
              <div className="lobby-grid">
                <div className="form-group">
                  <label>房間代碼（6 碼）</label>
                  <div className="row-inline">
                    <input
                      value={roomCode}
                      maxLength={6}
                      onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                      className="input-code"
                    />
                    <button className="btn-secondary" onClick={() => setRoomCode(generateRoomCode())}>
                      隨機產生
                    </button>
                  </div>
                </div>

                {mode === 'quick' ? (
                  <>
                    <div className="form-group">
                      <label>對戰人數</label>
                      <div className="hint-text">本機單人對戰 2 AI；不同機連線對打請用上方「快速對戰」。</div>
                    </div>
                    <div className="form-group">
                      <label>戰略版圖</label>
                      <select
                        value={mapPreset}
                        onChange={(e) => setMapPreset(e.target.value as QuickMapPreset)}
                      >
                        <option value="standard_3k">標準三足鼎立圖（19 據點）</option>
                        <option value="river_naval">江河水戰圖（多水域與渡口）</option>
                        <option value="mountain_pass">山地關隘圖（五大關隘）</option>
                        <option value="full_13_provinces">十三州完整大地圖（25 據點）</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>勝利條件</label>
                      <select
                        value={quickVictory}
                        onChange={(e) => setQuickVictory(e.target.value as QuickVictoryRule)}
                      >
                        <option value="unify">霸業統一（佔領全圖或消滅敵對勢力）</option>
                        <option value="capture_capital_12">12 回合內奪下洛陽／長安</option>
                        <option value="hold_8_turns">堅守主城 8 回合</option>
                        <option value="kill_30000">累計殲滅敵軍 30,000 兵</option>
                      </select>
                    </div>
                    <div className="form-group checkbox-row">
                      <label>
                        <input
                          type="checkbox"
                          checked={fairLevel10}
                          onChange={(e) => setFairLevel10(e.target.checked)}
                        />
                        公平競技（全員鎖定 Lv.10，開局即解鎖偏將軍與 T3 特種兵）
                      </label>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="form-group">
                      <label>房間人數上限（4～16 人）</label>
                      <input
                        type="number"
                        min={4}
                        max={16}
                        value={maxPlayers}
                        onChange={(e) =>
                          setMaxPlayers(Math.max(4, Math.min(16, Number(e.target.value))))
                        }
                      />
                    </div>
                    <div className="form-group">
                      <label>勝利條件</label>
                      <select
                        value={brVictory}
                        onChange={(e) => setBrVictory(e.target.value as BrVictoryRule)}
                      >
                        <option value="hold_capital_5m">佔領洛陽／長安並連續守住 5 分鐘</option>
                        <option value="score_30m">對局 30 分鐘依總積分結算第一</option>
                        <option value="last_survivor">最後存活者獲勝</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>連線伺服器（選填，留空即開 AI 房間）</label>
                      <input
                        placeholder="ws://localhost:8787"
                        value={wsUrl}
                        onChange={(e) => setWsUrl(e.target.value)}
                      />
                    </div>
                    <div className="form-group checkbox-row">
                      <label>
                        <input
                          type="checkbox"
                          checked={fillWithAi}
                          onChange={(e) => setFillWithAi(e.target.checked)}
                        />
                        以 AI 補滿剩餘席位
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={newbieProtection}
                          onChange={(e) => setNewbieProtection(e.target.checked)}
                        />
                        前 3 分鐘免戰保護期
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={bountyEnabled}
                          onChange={(e) => setBountyEnabled(e.target.checked)}
                        />
                        討伐懸賞（擊敗第一名軍資 +50%）
                      </label>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="setup-section">
              <div className="section-heading">四、加碼設定（難度／歷史戰役／劇情模式）</div>
              <div className="lobby-grid">
                <div className="form-group">
                  <label>AI 難度</label>
                  <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)}>
                    {DIFFICULTIES.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}｜{d.desc}</option>
                    ))}
                  </select>
                  {DIFFICULTY_GUIDE.map((d) => (
                    <div key={d.id} className="hint-text"><strong>{d.name}：</strong>{d.desc}</div>
                  ))}
                </div>
                <div className="form-group">
                  <label>我軍等級選擇（敵軍不變）</label>
                  <select value={armyLevelMode} onChange={(e) => setArmyLevelMode(e.target.value as ArmyLevelMode)}>
                    {ARMY_LEVEL_MODES.map((m) => (<option key={m.id} value={m.id}>{m.name}｜{m.desc}</option>))}
                  </select>
                  <div className="hint-text">等級影響：武／統／智額外加成（Lv99 +29）、計謀學習門檻、統兵上限（照 Lv30 封頂）。</div>
                </div>
                {mode === 'quick' && (
                  <div className="form-group">
                    <label>⚡ 名戰役跳關（8 場戰役直接開打，以各戰役建議勢力出戰）</label>
                    <div className="btn-wrap">
                      {SCENARIOS.map((sc) => (
                        <button key={sc.id} type="button" className="btn-warning btn-sm" onClick={() => handleQuickExperience(sc)} title={`${sc.desc}｜目標：${sc.objective}`}>
                          名戰役：{sc.name}（{FACTION_DESC[sc.suggestedFaction as Exclude<FactionId, 'neutral'>].name}）
                        </button>
                      ))}
                    </div>
                    <div className="hint-text">名戰役跳關固定用該戰役建議勢力與推薦 5 將（不用先點將），目標城才打得到；想用自己勢力打劇本，請用下方「歷史戰役」開局。</div>
                  </div>
                )}
                {mode === 'quick' && (
                  <div className="form-group">
                    <label>歷史戰役（選了直接用劇本開局）</label>
                    <select
                      value={scenarioId ?? ''}
                      onChange={(e) => {
                        const v = e.target.value as ScenarioId | '';
                        setScenarioId(v || null);
                        const sc = SCENARIOS.find((x) => x.id === v);
                        if (sc) setMapPreset(sc.mapPreset);
                      }}
                    >
                      <option value="">不用劇本（一般開局）</option>
                      {SCENARIOS.map((sc) => (
                        <option key={sc.id} value={sc.id}>{sc.name}（{sc.year}）｜{sc.objective}</option>
                      ))}
                    </select>
                    {scenarioId && (
                      <div className="hint-text">{SCENARIOS.find((x) => x.id === scenarioId)?.desc}</div>
                    )}
                    <label>
                      <input type="checkbox" checked={storyMode} onChange={(e) => setStoryMode(e.target.checked)} />
                      劇情模式（開局先看武將對話、做選擇，影響金幣糧食名聲士氣；共 {STORY_CHAPTERS.length} 章對應歷史戰役）
                    </label>
                  </div>
                )}
                <div className="form-group checkbox-row">
                  <label>
                    <input type="checkbox" checked={twoPlayerLocal} onChange={(e) => setTwoPlayerLocal(e.target.checked)} />
                    雙人同機對戰（1P 操作攻方、2P 操作守方，同一台輪流下令）
                  </label>
                  <label>
                    <input type="checkbox" checked={useCustomGeneral} onChange={(e) => setUseCustomGeneral(e.target.checked)} />
                    加入自創武將{loadCustomGeneral() ? `（${loadCustomGeneral()?.name}）` : '（尚未建立，先點上方編輯器）'}
                  </label>
                  <label>
                    <input type="checkbox" checked={useCustomMap} onChange={(e) => setUseCustomMap(e.target.checked)} />
                    使用自創地圖{loadCustomMap() ? `（${loadCustomMap()?.name}）` : '（尚未建立，先點上方編輯器）'}
                  </label>
                  <button className="btn-secondary btn-sm" onClick={() => setShowCustomEditor(true)}>
                    ✏️ 開啟自創武將／地圖編輯器
                  </button>
                  {customNotice && <div className="hint-text">{customNotice}</div>}
                </div>
              </div>
            </div>

            <button
              className="btn-imperial btn-launch"
              disabled={selectedGeneralIds.length === 0}
              onClick={handleLaunch}
            >
              點將完畢・率領 {selectedGeneralIds.length} 名大將出征（房間 {roomCode}）
            </button>
          </div>
        </div>
      )}

      {showQuickPlay && <QuickPlayModal onClose={() => setShowQuickPlay(false)} onStartGame={onStartGame} />}
      {showRound19 && (
        <Round19Panel
          onClose={() => setShowRound19(false)}
          onStartCustomBattle={(map: CustomBattleMap) => {
            setShowRound19(false);
            const loadout = defaultQuickLoadout(RECOMMENDED_5.shu.slice(0, 3), 'field');
            onStartGame({
              roomCode: 'CUSTOM', mode: 'quick', maxPlayers: 2, fillWithAi: true,
              playerFaction: 'shu', selectedGeneralIds: loadout.map((s) => s.generalId),
              mapPreset: 'standard_3k', quickVictory: 'unify', difficulty: 'normal',
              scenarioId: null, storyMode: false, twoPlayerLocal: false, armyLevelMode,
              customBattleMap: { name: map.name, size: map.size, terrain: map.terrain, weather: map.weather, night: map.night },
              quickPlay: {
                teamSize: 1, battleKind: 'field', mapSize: map.size === 8 ? 'small' : 'standard',
                maxTurns: 12, playerFaction: 'shu', enemyFaction: 'wei', loadout,
                items: { herb: 2, wine: 1, clear: 1 }, opponent: 'ai',
              },
            });
          }}
        />
      )}
      {showCustomEditor && (
        <CustomEditor
          nodes={createMapNodes(mapPreset, false, playerFaction).map((n) => ({ id: n.id, name: n.name, owner: n.owner }))}
          onSaveGeneral={(input) => { saveCustomGeneral(input); setUseCustomGeneral(true); setCustomNotice(`已儲存自創武將 ${input.name}，開局會加入。`); }}
          onSaveMap={(input) => { saveCustomMap(input); setUseCustomMap(true); setCustomNotice(`已儲存自創地圖 ${input.name}，開局會套用城池歸屬。`); }}
          onClose={() => setShowCustomEditor(false)}
        />
      )}
      {showOnboarding && (
        <OnboardingModal
          onClose={closeOnboarding}
          onApplyBeginner={applyBeginnerPreset}
          onQuickPlay={() => { closeOnboarding(); setShowQuickPlay(true); }}
          onQuickExperience={() => { closeOnboarding(); setStep('welcome'); }}
        />
      )}
      {/* 第四輪：新手教學 */}
      {showTutorial && <TutorialModal onClose={() => setShowTutorial(false)} />}
      {showHowTo && <HowToPlayModal onClose={() => setShowHowTo(false)} />}
      {showSettings && (
        <SettingsPanel
          settings={uiSettings}
          onChange={(next) => setUiSettings(applyUiSettings(saveUiSettings(next)))}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showLeaderboard && (
        <div className="modal-overlay" onClick={() => setShowLeaderboard(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header"><h3>🏆 全玩家排行榜（Cloudflare）</h3><button className="btn-mini" onClick={() => setShowLeaderboard(false)}>關閉</button></div>
            {cloudBoardNote && <p className="hint-text">{cloudBoardNote}</p>}
            {cloudRecordsNote && <p className="hint-text">{cloudRecordsNote}</p>}
            <p className="hint-text">玩家總數包含已登記但還沒打完／還沒送分的玩家，所以可能比榜上名次多；榜單只列有成績的人。</p>
            {cloudBoard === null ? (
              <p className="hint-text">正在讀全玩家排行榜…（連不上會顯示原因，不會假裝有成績）</p>
            ) : cloudBoard.length === 0 ? (
              <p className="hint-text">全玩家排行榜還沒有成績，打完一局結算就會自動送分上榜。</p>
            ) : (
              <ol>{cloudBoard.map((e, i) => (<li key={i}>{e.name}｜{leaderboardModeLabel(e.mode)}｜{e.score} 分｜{e.cities} 城｜{e.turns} 回合</li>))}</ol>
            )}
            <h4>本機排行榜</h4>
            {listLocalScores().length === 0 ? (
              <p className="hint-text">還沒有本機紀錄。打完一局就會記在這裡。</p>
            ) : (
              <ol>{listLocalScores().map((e, i) => (<li key={i}>{e.name}｜{e.faction}｜{e.score} 分｜{e.cities} 城｜{e.turns} 回合</li>))}</ol>
            )}
          </div>
        </div>
      )}

      {/* Stratagem Codex Modal */}
      {showStratagemCodex && (
        <div className="modal-overlay" onClick={() => setShowStratagemCodex(false)}>
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>📜 《三國演義》×《三國志》完整計謀與攻伐總覽（共 {STRATAGEMS.length} 計）</h3>
              <button className="btn-mini" onClick={() => setShowStratagemCodex(false)}>
                關閉
              </button>
            </div>
            <div className="codex-grid">
              {STRATAGEMS.map((s) => (
                <div key={s.id} className="codex-item">
                  <div className="row-between">
                    <strong>{s.name}</strong>
                    <span className="badge">智≥{s.zhiThreshold}｜體{s.staminaCost}｜{s.scope === 'strategic' ? '大地圖' : '戰場'}</span>
                  </div>
                  <div className="hint-text" style={{ marginTop: 4 }}>{s.effectDesc}</div>
                  <div className="codex-sig">★ {s.signatureDesc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Future Quests Placeholder Modal（Google 登入按鈕已改為明確標示「尚未開放」的禁用按鈕，不再開預留視窗） */}
      {showFutureNotice && (
        <div className="modal-overlay" onClick={() => setShowFutureNotice(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>📋 任務清單（預留模組）</h3>
              <button className="btn-mini" onClick={() => setShowFutureNotice(null)}>
                關閉
              </button>
            </div>
            <p style={{ lineHeight: 1.6, color: '#e2d6be' }}>
              此處已預留每日／每週任務清單面板。目前遊戲內已支援每位武將的「純數據挑戰任務」（累計攻城 3 次、單挑勝 2 次、計謀命中 5 次、累計殲敵 5,000 兵），未來結合 Google 登入後將可領取跨局獎勵。
            </p>
            <div className="modal-footer">
              <button className="btn-primary" onClick={() => setShowFutureNotice(null)}>
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
