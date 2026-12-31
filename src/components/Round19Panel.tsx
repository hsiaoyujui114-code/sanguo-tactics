// 第十九輪中心：養成／抽卡圖鑑／每日簽到任務／成就獎盃牆稱號／
// 隨機地圖＋地圖編輯器分享碼／外交內政俘虜（遊戲中）／好友軍團賽季／
// 戰績回放分享／聊天觀戰。本地真做；真連線走 Firebase，未設定誠實標示。
import React, { useMemo, useState } from 'react';
import { GENERAL_SEEDS } from '../data/generals';
import type { FactionId, General, TerrainType, WeatherType } from '../types/game';
import {
  addFriend, addGrowthExp, bumpDaily, claimDailyTask, claimTrophy, collectionStats,
  createGuild, DAILY_TASKS, decodeMapShare, decodeReplayShare, drawGacha,
  encodeMapShare, encodeReplayShare, factionName, generateRandomMap, growthLevel,
  growthExpForLevel, learnSkill, loadProfile, mostUsedGenerals, QUICK_CHAT_PHRASES,
  rarityOf, saveProfile, seasonRank, SIGN_REWARDS, signInToday, skillBonuses,
  skillPoints, SKILL_TREE, TROPHIES, unlockedTitles, validateCustomMap, vibrateDevice,
  winRate, type CustomBattleMap, type DiplomacyAction, type InternalAction,
  type PrisonerAction, type Round19Profile,
} from '../utils/round19';
import {
  createOrJoinCloudGuild, inviteFriendToRoom, onlineStatusText, publishPresence,
  readPresence, sendRoomChat, spectateRoom, submitSeasonPoints, subscribeRoomChat,
} from '../utils/firebaseOnline';
import { isCloudConfigured } from '../utils/cloudSave';

export interface Round19GameContext {
  playerFaction: FactionId;
  generals: General[];
  prisoners: General[];
  gold: number;
  food: number;
  reputation: number;
  selectedNodeName?: string;
  onDiplomacy: (action: DiplomacyAction, target: FactionId) => void;
  onInternal: (kind: InternalAction) => void;
  onPrisoner: (generalId: string, action: PrisonerAction) => void;
}

interface Props {
  onClose: () => void;
  context?: Round19GameContext;
  onStartCustomBattle?: (map: CustomBattleMap) => void;
}

type Tab = 'growth' | 'daily' | 'map' | 'state' | 'social' | 'records' | 'chat';
const TERRAIN_CYCLE: TerrainType[] = ['plain', 'forest', 'mountain', 'water', 'wall'];
const TERRAIN_ICON: Record<TerrainType, string> = { plain: '·', forest: '🌲', mountain: '⛰', water: '🌊', wall: '🧱' };
const FACTIONS: Exclude<FactionId, 'neutral'>[] = ['wei', 'shu', 'wu', 'qun', 'nanman'];

export const Round19Panel: React.FC<Props> = ({ onClose, context, onStartCustomBattle }) => {
  const [tab, setTab] = useState<Tab>('growth');
  const [profile, setProfile] = useState<Round19Profile>(() => loadProfile());
  const [notice, setNotice] = useState('');
  const [selGeneral, setSelGeneral] = useState('guanyu');
  const [gachaResults, setGachaResults] = useState<string[]>([]);
  const [rarityFilter, setRarityFilter] = useState<'all' | 'SSR' | 'SR' | 'R'>('all');
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 90000) + 1000);
  const [editMap, setEditMap] = useState<CustomBattleMap>(() => generateRandomMap(seed, 10));
  const [shareText, setShareText] = useState('');
  const [friendName, setFriendName] = useState('');
  const [friendCode, setFriendCode] = useState('');
  const [guildName, setGuildName] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [chatText, setChatText] = useState('');
  const [diploTarget, setDiploTarget] = useState<FactionId>('wei');

  const update = (next: Round19Profile, msg?: string) => {
    setProfile(next); saveProfile(next);
    if (msg) setNotice(msg);
  };
  const stats = useMemo(() => collectionStats(profile), [profile]);
  const growth = profile.growth[selGeneral] || { exp: 0, skills: [] };
  const bonus = skillBonuses(growth);
  const cloudReady = isCloudConfigured();

  const doDraw = (times: number) => {
    const res = drawGacha(profile, times);
    if (!res.ok) { setNotice(res.reason); return; }
    update(res.profile, res.reason);
    setGachaResults(res.results.map((r) => `${r.rarity} ${r.name}${r.isNew ? '（新！）' : `（第 ${r.count} 張，重複轉養成經驗）`}${r.pityHit ? '【保底】' : ''}`));
    if (profile.vibration) vibrateDevice(res.results.some((r) => r.rarity === 'SSR') ? [80, 40, 120] : 40);
  };

  const cellClick = (x: number, y: number) => {
    setEditMap((m) => {
      const terrain = m.terrain.map((row) => [...row]);
      const cur = terrain[y][x];
      terrain[y][x] = TERRAIN_CYCLE[(TERRAIN_CYCLE.indexOf(cur) + 1) % TERRAIN_CYCLE.length];
      return { ...m, terrain };
    });
  };

  const onlineCall = async (fn: () => Promise<{ ok: boolean; reason: string }>) => {
    const res = await fn();
    setNotice(res.reason);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card round19-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>🌟 養成抽卡中心（稱號：{profile.title}）</h3>
          <button className="btn-mini" onClick={onClose}>關閉</button>
        </div>
        <div className="hint-text">
          🎟 招募券 {profile.tickets}｜圖鑑 {stats.owned}/{stats.total}（{stats.pct}%）｜本季 {profile.season.id.replace('-','年')}月 {profile.season.points} 分・{seasonRank(profile.season.points)}｜
          {cloudReady ? '真連線可用。' : '好友名單／段位／軍團先存本機，真連線尚未開放。'}
        </div>
        {notice && <div className="hint-text round19-notice">{notice}</div>}
        <div className="round19-tabs">
          {([['growth', '養成・抽卡'], ['daily', '每日・成就'], ['map', '隨機地圖・編輯器'], ['state', '外交・內政・俘虜'], ['social', '好友・軍團・賽季'], ['records', '戰績・回放'], ['chat', '聊天・觀戰']] as [Tab, string][]).map(([id, label]) => (
            <button key={id} className={`btn-mini ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>

        {tab === 'growth' && (
          <div>
            <div className="section-label">🎴 抽卡（SSR 5%／SR 25%／R 70%，30 抽保底 SSR）</div>
            <div className="round19-row">
              <button className="btn-primary btn-sm" onClick={() => doDraw(1)}>抽 1 次（1 券）</button>
              <button className="btn-warning btn-sm" onClick={() => doDraw(10)}>抽 10 次（10 券）</button>
              <span className="hint-text">保底進度 {profile.pity}/30；重複卡自動轉該武將養成經驗。</span>
            </div>
            {gachaResults.length > 0 && <div className="hint-text">{gachaResults.join('、')}</div>}
            <div className="section-label">📖 圖鑑收集（SSR {stats.byRarity.SSR.owned}/{stats.byRarity.SSR.total}＋SR {stats.byRarity.SR.owned}/{stats.byRarity.SR.total}＋R {stats.byRarity.R.owned}/{stats.byRarity.R.total}＝共 {stats.total} 位）</div>
            <div className="round19-row">
              {(['all', 'SSR', 'SR', 'R'] as const).map((r) => (
                <button key={r} className={`btn-mini ${rarityFilter === r ? 'active' : ''}`} onClick={() => setRarityFilter(r)}>{r === 'all' ? '全部' : r}</button>
              ))}
            </div>
            <div className="round19-collection">
              {GENERAL_SEEDS.filter((g) => rarityFilter === 'all' || rarityOf(g.priceTier) === rarityFilter).map((g) => {
                const count = profile.collection[g.id] || 0;
                return (
                  <button key={g.id} className={`round19-card-item ${count ? '' : 'locked'} ${selGeneral === g.id ? 'active' : ''}`}
                    onClick={() => setSelGeneral(g.id)} title={`${g.title}｜${factionName(g.faction)}`}>
                    {rarityOf(g.priceTier)} {count ? g.name : '？？？'}{count > 1 ? ` ×${count}` : ''}
                  </button>
                );
              })}
            </div>
            <div className="section-label">💪 武將養成：{GENERAL_SEEDS.find((g) => g.id === selGeneral)?.name}（養成 Lv{growthLevel(growth.exp)}，經驗 {growth.exp}/{growthExpForLevel(growthLevel(growth.exp) + 1)}，技能點 {skillPoints(growth)}）</div>
            <div className="hint-text">目前加成：武 +{bonus.wu}、統 +{bonus.tong}、智 +{bonus.zhi}、移動 +{bonus.move}、氣力上限 +{bonus.stamina}（開局帶進戰場生效；打仗也會漲經驗）</div>
            <div className="round19-row">
              <button className="btn-secondary btn-sm" disabled={profile.tickets < 1} onClick={() => {
                let next = { ...profile, tickets: profile.tickets - 1 };
                next = addGrowthExp(next, selGeneral, 100);
                next = bumpDaily(next, 'train', 1);
                update(next, `訓練完成：經驗 +100（花 1 券），養成 Lv${growthLevel((next.growth[selGeneral] || { exp: 0 }).exp)}。`);
              }}>訓練 +100 經驗（1 券）</button>
            </div>
            <div className="round19-skills">
              {SKILL_TREE.map((s) => {
                const learned = growth.skills.includes(s.id);
                return (
                  <button key={s.id} className={`btn-mini ${learned ? 'active' : ''}`} disabled={learned}
                    title={`${s.branch}｜${s.desc}${s.need ? `｜需先學 ${SKILL_TREE.find((x) => x.id === s.need)?.name}` : ''}`}
                    onClick={() => {
                      const res = learnSkill(profile, selGeneral, s.id);
                      if (res.ok) update(bumpDaily(res.profile, 'train', 1), res.reason);
                      else setNotice(res.reason);
                    }}>
                    {learned ? '✓ ' : ''}{s.branch}・{s.name}（{s.desc}）
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'daily' && (
          <div>
            <div className="section-label">📅 每日簽到（連續 {profile.daily.streak} 天）</div>
            <div className="hint-text">連續獎勵：{SIGN_REWARDS.map((r, i) => `第${i + 1}天 ${r}券`).join('、')}</div>
            <button className="btn-primary btn-sm" disabled={profile.daily.signed} onClick={() => {
              const res = signInToday(profile);
              update(res.profile, res.reason);
            }}>{profile.daily.signed ? '今天已簽到' : '簽到領券'}</button>
            <div className="section-label">📋 每日任務</div>
            {DAILY_TASKS.map((t) => {
              const prog = profile.daily.progress[t.event] || 0;
              const claimed = profile.daily.claimed.includes(t.id);
              return (
                <div key={t.id} className="round19-row">
                  <span>{t.name}（{Math.min(prog, t.target)}/{t.target}）獎勵 {t.rewardTickets} 券</span>
                  <button className="btn-mini" disabled={claimed || prog < t.target} onClick={() => {
                    const res = claimDailyTask(profile, t.id);
                    update(res.profile, res.reason);
                  }}>{claimed ? '已領' : '領取'}</button>
                </div>
              );
            })}
            <div className="section-label">🏆 成就獎盃牆</div>
            {TROPHIES.map((t) => {
              const done = t.check(profile);
              const claimed = profile.achievementsClaimed.includes(t.id);
              return (
                <div key={t.id} className="round19-row">
                  <span>{claimed ? '🏆' : done ? '✨' : '🔒'} {t.name}：{t.desc}（稱號「{t.title}」＋{t.rewardTickets} 券）</span>
                  <button className="btn-mini" disabled={claimed || !done} onClick={() => {
                    const res = claimTrophy(profile, t.id);
                    update(res.profile, res.reason);
                  }}>{claimed ? '已領' : '領取'}</button>
                </div>
              );
            })}
            <div className="section-label">🎖 我的稱號</div>
            <div className="round19-row">
              {unlockedTitles(profile).map((title) => (
                <button key={title} className={`btn-mini ${profile.title === title ? 'active' : ''}`}
                  onClick={() => update({ ...profile, title }, `稱號換成「${title}」。`)}>{title}</button>
              ))}
            </div>
            <label className="hint-text">
              <input type="checkbox" checked={profile.vibration} onChange={(e) => update({ ...profile, vibration: e.target.checked })} />
              {' '}手機震動回饋（抽到 SSR、被打、勝利時震動）
            </label>
          </div>
        )}

        {tab === 'map' && (
          <div>
            <div className="section-label">🎲 隨機地圖產生器＋🛠 地圖編輯器（點格子換地形）</div>
            <div className="round19-row">
              <label>種子 <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 1)} style={{ width: 90 }} /></label>
              <button className="btn-secondary btn-sm" onClick={() => setEditMap(generateRandomMap(seed, editMap.size))}>產生隨機地圖</button>
              <button className="btn-mini" onClick={() => { const nextSeed = Math.floor(Math.random() * 90000) + 1000; setSeed(nextSeed); setEditMap(generateRandomMap(nextSeed, editMap.size)); }}>換一張</button>
              <select value={editMap.size} onChange={(e) => setEditMap(generateRandomMap(seed, Number(e.target.value) as 8 | 10))}>
                <option value={8}>8×8</option><option value={10}>10×10</option>
              </select>
              <select value={editMap.weather} onChange={(e) => setEditMap({ ...editMap, weather: e.target.value as WeatherType })}>
                <option value="sunny">晴</option><option value="rain">雨（禁火）</option><option value="wind">大風</option>
                <option value="fog">大霧</option><option value="winter">寒冬雪地（移動-1）</option>
              </select>
              <label><input type="checkbox" checked={editMap.night} onChange={(e) => setEditMap({ ...editMap, night: e.target.checked })} /> 夜戰</label>
            </div>
            <div className="round19-row">
              <input value={editMap.name} onChange={(e) => setEditMap({ ...editMap, name: e.target.value })} placeholder="地圖名字" />
              <span className="hint-text">點格子依序換：平地→森林→山地→水域→城牆</span>
            </div>
            <div className="round19-mapgrid" style={{ gridTemplateColumns: `repeat(${editMap.size}, 1fr)` }}>
              {editMap.terrain.map((row, y) => row.map((cell, x) => (
                <button key={`${x}-${y}`} className={`round19-cell terrain-${cell}`} onClick={() => cellClick(x, y)} title={`${x},${y} ${cell}`}>
                  {TERRAIN_ICON[cell]}
                </button>
              )))}
            </div>
            <div className="round19-row">
              <button className="btn-primary btn-sm" disabled={!onStartCustomBattle} title={onStartCustomBattle ? '' : '在大廳或遊戲中開啟才能直接開打'}
                onClick={() => onStartCustomBattle?.(editMap)}>用這張地圖快速開打（打 AI）</button>
              <button className="btn-secondary btn-sm" onClick={() => {
                const v = validateCustomMap(editMap);
                if (!v.ok) { setNotice(v.reason || '地圖不合法'); return; }
                const saved = { ...editMap, id: `map_${Date.now()}`, createdAt: Date.now() };
                update({ ...profile, maps: [saved, ...profile.maps].slice(0, 20) }, `地圖「${saved.name}」已存到本地（共 ${Math.min(profile.maps.length + 1, 20)} 張）。`);
              }}>存地圖</button>
              <button className="btn-mini" onClick={() => setShareText(encodeMapShare(editMap))}>產生分享碼</button>
            </div>
            {profile.maps.length > 0 && (
              <div className="round19-row">
                <span>已存地圖：</span>
                {profile.maps.map((m) => (
                  <button key={m.id} className="btn-mini" onClick={() => setEditMap(m)}>{m.name}（{m.size}×{m.size}{m.night ? '・夜' : ''}）</button>
                ))}
              </div>
            )}
            <div className="section-label">🔗 分享碼（貼給朋友，他貼回來就能玩同一張圖）</div>
            <textarea value={shareText} onChange={(e) => setShareText(e.target.value)} rows={3} style={{ width: '100%' }} placeholder="MAP1.… 或 RPL1.…" />
            <div className="round19-row">
              <button className="btn-mini" onClick={() => {
                const m = decodeMapShare(shareText);
                if (m) { setEditMap(m); setNotice(`已載入分享地圖「${m.name}」。`); }
                else setNotice('分享碼不正確（要 MAP1. 開頭）。');
              }}>載入地圖分享碼</button>
              <button className="btn-mini" onClick={() => {
                const r = decodeReplayShare(shareText);
                if (r) update({ ...profile, replays: [r, ...profile.replays].slice(0, 20) }, `已匯入回放「${r.title}」，到「戰績・回放」看。`);
                else setNotice('回放碼不正確（要 RPL1. 開頭）。');
              }}>匯入回放分享碼</button>
            </div>
          </div>
        )}

        {tab === 'state' && (
          <div>
            {!context ? (
              <div className="hint-text">外交（結盟／停戰／借道／聯姻／威脅）、內政（屯田／徵稅／修城／招募名士）、俘虜處置（招降／放走／關押／贖金）在遊戲進行中開啟這個中心就能用（要花政令點、AI 會回應）。先開一局再進來。</div>
            ) : (
              <>
                <div className="hint-text">我方 {factionName(context.playerFaction)}｜金 {context.gold}｜糧 {context.food}｜名聲 {context.reputation}{context.selectedNodeName ? `｜選中城：${context.selectedNodeName}` : ''}（外交／內政各花 1 政令點）</div>
                <div className="section-label">🤝 外交擴充（AI 依名聲與實力回應）</div>
                <div className="round19-row">
                  <select value={diploTarget} onChange={(e) => setDiploTarget(e.target.value as FactionId)}>
                    {FACTIONS.filter((f) => f !== context.playerFaction).map((f) => <option key={f} value={f}>{factionName(f)}</option>)}
                  </select>
                  {([['ally', '結盟'], ['truce', '停戰'], ['borrow_path', '借道'], ['marriage', '聯姻（300金）'], ['threaten', '威脅']] as [DiplomacyAction, string][]).map(([action, label]) => (
                    <button key={action} className="btn-secondary btn-sm" onClick={() => context.onDiplomacy(action, diploTarget)}>{label}</button>
                  ))}
                </div>
                <div className="section-label">🏯 內政擴充（作用在選中的我方城）</div>
                <div className="round19-row">
                  {([['tuntian', '屯田'], ['tax', '徵稅'], ['repair', '修城（100金）'], ['recruit_scholar', '招募名士']] as [InternalAction, string][]).map(([kind, label]) => (
                    <button key={kind} className="btn-secondary btn-sm" onClick={() => context.onInternal(kind)}>{label}</button>
                  ))}
                </div>
                <div className="section-label">⛓ 俘虜處置（{context.prisoners.length} 名）</div>
                {context.prisoners.length === 0 && <div className="hint-text">目前沒有俘虜。打贏戰鬥有機會俘虜敵將。</div>}
                {context.prisoners.map((p) => (
                  <div key={p.id} className="round19-row">
                    <span>{p.name}（{factionName(p.faction)}・忠誠 {p.loyalty}）</span>
                    {([['recruit', '招降'], ['release', '放走（名聲+8）'], ['hold', '關押（忠誠-10）'], ['ransom', '贖金']] as [PrisonerAction, string][]).map(([action, label]) => (
                      <button key={action} className="btn-mini" onClick={() => context.onPrisoner(p.id, action)}>{label}</button>
                    ))}
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {tab === 'social' && (
          <div>
            <div className="hint-text">{onlineStatusText()}</div>
            <div className="section-label">👥 好友（我的好友碼：{profile.myFriendCode}）</div>
            <div className="round19-row">
              <input value={friendName} onChange={(e) => setFriendName(e.target.value)} placeholder="好友名字" />
              <input value={friendCode} onChange={(e) => setFriendCode(e.target.value)} placeholder="好友碼" />
              <button className="btn-secondary btn-sm" onClick={() => {
                const res = addFriend(profile, friendName, friendCode);
                update(res.profile, res.reason);
              }}>加好友（本地名單）</button>
            </div>
            {profile.friends.map((f) => (
              <div key={f.code} className="round19-row">
                <span>{f.name}（{f.code}）</span>
                <button className="btn-mini" onClick={() => void onlineCall(() => readPresence(f.code))}>查在線狀態（Firebase）</button>
                <button className="btn-mini" onClick={() => void onlineCall(() => inviteFriendToRoom(f.code, roomCode, '我'))}>邀請進房間（先填下方房間碼）</button>
                <button className="btn-mini" onClick={() => update({ ...profile, friends: profile.friends.filter((x) => x.code !== f.code) }, `已移除好友 ${f.name}。`)}>移除</button>
              </div>
            ))}
            <div className="round19-row">
              <input value={roomCode} onChange={(e) => setRoomCode(e.target.value.toUpperCase())} placeholder="房間碼（6碼）" />
              <button className="btn-mini" onClick={() => void onlineCall(() => publishPresence('我', 'online', roomCode))}>發布我的在線狀態</button>
            </div>
            <div className="section-label">🛡 公會軍團</div>
            {profile.guild ? (
              <div className="hint-text">軍團「{profile.guild.name}」Lv{profile.guild.level}（經驗 {profile.guild.exp}，打贏 +20，升級送券）成員：{profile.guild.members.join('、')}</div>
            ) : (
              <div className="round19-row">
                <input value={guildName} onChange={(e) => setGuildName(e.target.value)} placeholder="軍團名字" />
                <button className="btn-secondary btn-sm" onClick={() => {
                  const res = createGuild(profile, guildName);
                  update(res.profile, res.reason);
                }}>建立軍團（本地）</button>
              </div>
            )}
            <div className="round19-row">
              <input value={guildName} onChange={(e) => setGuildName(e.target.value)} placeholder="雲端軍團名字" />
              <button className="btn-mini" onClick={() => void onlineCall(() => createOrJoinCloudGuild(guildName, '我'))}>建立／加入雲端軍團（Firebase）</button>
            </div>
            <div className="section-label">🏅 賽季排名段位（每月重置，積分保留一半）</div>
            <div className="hint-text">
              本季 {profile.season.id.replace('-','年')}月（每月1日自動換季）：{profile.season.points} 分・段位【{seasonRank(profile.season.points)}】・{profile.season.wins} 勝 {profile.season.losses} 敗。
              段位：青銅 0／白銀 250／黃金 500／白金 800／鑽石 1200／王者 2000。快速對戰勝 +30 起、敗 -15。
            </div>
            <button className="btn-mini" onClick={() => void onlineCall(() => submitSeasonPoints(profile.season.id, profile.season.points, '我'))}>
              上傳賽季積分
            </button>
          </div>
        )}

        {tab === 'records' && (
          <div>
            <div className="section-label">📊 戰績頁</div>
            <div className="hint-text">
              戰鬥 {profile.records.battles} 場｜{profile.records.wins} 勝 {profile.records.losses} 敗 {profile.records.draws} 和｜
              勝率 {winRate(profile)}%｜單場最高傷害紀錄 {profile.records.maxDamage}
            </div>
            <div className="hint-text">
              最常用武將：{mostUsedGenerals(profile).length
                ? mostUsedGenerals(profile).map((g) => `${g.name}（${g.count} 場）`).join('、')
                : '還沒有紀錄，打一場就會記。'}
            </div>
            <div className="section-label">▶ 回放分享（本地回放＋分享碼；雲端回放等 Firebase）</div>
            {profile.replays.length === 0 && <div className="hint-text">還沒有回放。打完戰鬥會自動存最近回放，可產生分享碼給朋友。</div>}
            {profile.replays.map((r) => (
              <div key={r.id} className="round19-replay">
                <div className="round19-row">
                  <strong>{r.title}</strong>
                  <span className="hint-text">{new Date(r.at).toLocaleString()}｜{r.nodeName}｜{r.winner}</span>
                  <button className="btn-mini" onClick={() => { setShareText(encodeReplayShare(r)); setTab('map'); setNotice('回放分享碼已產生（在地圖頁的分享碼框），複製給朋友即可。'); }}>產生分享碼</button>
                </div>
                <div className="hint-text">{r.logLines.slice(-6).join('／')}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'chat' && (
          <div>
            <div className="hint-text">{onlineStatusText()} 本地聊天記錄會存下來；真房間聊天／觀戰走 Firebase。</div>
            <div className="section-label">💬 快捷喊話</div>
            <div className="round19-row">
              {QUICK_CHAT_PHRASES.map((phrase) => (
                <button key={phrase} className="btn-mini" onClick={() => {
                  const next = { ...profile, chatLog: [...profile.chatLog, { from: '我', text: phrase, at: Date.now() }].slice(-50) };
                  update(next);
                  if (roomCode) void onlineCall(() => sendRoomChat(roomCode, '我', phrase));
                }}>{phrase}</button>
              ))}
            </div>
            <div className="round19-row">
              <input value={roomCode} onChange={(e) => setRoomCode(e.target.value.toUpperCase())} placeholder="房間碼（6碼）" />
              <input value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="打字聊天…" />
              <button className="btn-secondary btn-sm" onClick={() => {
                if (!chatText.trim()) return;
                const next = { ...profile, chatLog: [...profile.chatLog, { from: '我', text: chatText.trim(), at: Date.now() }].slice(-50) };
                update(next);
                if (roomCode) void onlineCall(() => sendRoomChat(roomCode, '我', chatText));
                setChatText('');
              }}>送出</button>
            </div>
            <div className="round19-row">
              <button className="btn-mini" onClick={() => void onlineCall(async () => {
                const res = await subscribeRoomChat(roomCode, (msgs) => {
                  setProfile((prev) => {
                    const next = { ...prev, chatLog: msgs.map((m) => ({ from: m.name, text: m.text, at: m.atMs })) };
                    saveProfile(next); return next;
                  });
                }, setNotice);
                return res;
              })}>訂閱房間聊天（Firebase）</button>
              <button className="btn-mini" onClick={() => void onlineCall(async () => {
                const res = await spectateRoom(roomCode, (room) => {
                  setNotice(`觀戰中：房間 ${room.code} ${room.status}，第 ${room.battle?.turn ?? '-'} 回合，${room.battle?.targetNodeName ?? ''}（只看不下令）。`);
                }, setNotice);
                return res;
              })}>觀戰這個房間（Firebase）</button>
            </div>
            <div className="section-label">聊天記錄</div>
            {profile.chatLog.slice(-20).map((m, i) => (
              <div key={i} className="hint-text">{m.from}：{m.text}</div>
            ))}
            {profile.chatLog.length === 0 && <div className="hint-text">還沒有訊息，點上面快捷喊話試試。</div>}
          </div>
        )}
      </div>
    </div>
  );
};
