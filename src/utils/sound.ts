// 第四輪：音效／音樂（Web Audio，不用任何外部音檔）。
// 全專案原本零音效；這裡用振盪器現做點擊、出征、戰鬥、勝利、敗北、金幣音。
// 瀏覽器要使用者先點一下頁面才能出聲，所以 AudioContext 是懶建立的，
// 第一次 play 時才建，失敗（被瀏覽器擋）就靜靜不響，不影響遊戲。

export type SoundName = 'click' | 'march' | 'battle' | 'victory' | 'defeat' | 'coin' | 'error';

const KEY = 'sanguo_sound_enabled_v1';
let ctx: AudioContext | null = null;
let enabled = true;
try {
  enabled = localStorage.getItem(KEY) !== '0';
} catch {
  enabled = true;
}

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(v: boolean): void {
  enabled = v;
  try {
    localStorage.setItem(KEY, v ? '1' : '0');
  } catch {
    // 忽略
  }
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(
  ac: AudioContext,
  freq: number,
  startAt: number,
  dur: number,
  type: OscillatorType = 'sine',
  vol = 0.12
): void {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(vol, ac.currentTime + startAt);
  gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + startAt + dur);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(ac.currentTime + startAt);
  osc.stop(ac.currentTime + startAt + dur + 0.02);
}

const SEQUENCES: Record<SoundName, Array<[number, number, number, OscillatorType?, number?]>> = {
  click: [[660, 0, 0.06, 'sine', 0.06]],
  coin: [
    [880, 0, 0.08, 'sine', 0.1],
    [1318, 0.08, 0.12, 'sine', 0.1],
  ],
  march: [
    [220, 0, 0.1, 'triangle', 0.12],
    [330, 0.1, 0.1, 'triangle', 0.12],
    [440, 0.2, 0.14, 'triangle', 0.12],
  ],
  battle: [
    [180, 0, 0.12, 'square', 0.08],
    [140, 0.1, 0.16, 'square', 0.08],
    [220, 0.22, 0.12, 'square', 0.07],
  ],
  victory: [
    [523, 0, 0.14, 'sine', 0.12],
    [659, 0.14, 0.14, 'sine', 0.12],
    [784, 0.28, 0.2, 'sine', 0.12],
    [1047, 0.48, 0.3, 'sine', 0.12],
  ],
  defeat: [
    [392, 0, 0.18, 'sine', 0.1],
    [330, 0.18, 0.18, 'sine', 0.1],
    [262, 0.36, 0.3, 'sine', 0.1],
  ],
  error: [[160, 0, 0.15, 'square', 0.07]],
};

export function playSound(name: SoundName): void {
  if (!enabled) return;
  const ac = getCtx();
  if (!ac) return;
  try {
    for (const [freq, at, dur, type, vol] of SEQUENCES[name]) {
      tone(ac, freq, at, dur, type ?? 'sine', vol ?? 0.12);
    }
  } catch {
    // 音效失敗不影響遊戲
  }
}

// ===== 第七輪：背景音樂 BGM（Web Audio 本地生成循環旋律，不用外部音檔）=====
// 五聲音階慢板旋律＋低音伴奏，音量壓低不蓋過音效；開關記在 localStorage，
// 預設關閉（瀏覽器也不允許沒互動就自動出聲）。任何失敗都靜靜不響，不影響遊戲。
const BGM_KEY = 'sanguo_bgm_enabled_v1';
let bgmEnabled = false;
try {
  bgmEnabled = localStorage.getItem(BGM_KEY) === '1';
} catch {
  bgmEnabled = false;
}
let bgmTimer: number | null = null;
let bgmGain: GainNode | null = null;
let bgmOscs: OscillatorNode[] = [];

// [頻率, 起始拍]，一拍 0.45 秒，共 32 拍一循環（約 14.4 秒）
// 第十九輪：音樂換曲——大地圖慢板／戰鬥快板鼓點／勝利凱旋
export type BgmScene = 'map' | 'battle' | 'victory';
let bgmScene: BgmScene = 'map';
export function getBgmScene(): BgmScene { return bgmScene; }
export function setBgmScene(scene: BgmScene): void {
  if (bgmScene === scene) return;
  bgmScene = scene;
  if (bgmEnabled && bgmTimer !== null) { stopBgm(); startBgm(); }
}
const BGM_MELODIES: Record<BgmScene, Array<[number, number, number]>> = {
  map: [], // 下方 BGM_MELODY 即大地圖曲，schedule 時取用
  battle: [
    [220, 0, 1], [220, 1, 1], [261.63, 2, 1], [329.63, 3, 1], [392, 4, 2], [329.63, 6, 1], [261.63, 7, 1],
    [220, 8, 1], [220, 9, 1], [246.94, 10, 1], [293.66, 11, 1], [349.23, 12, 2], [293.66, 14, 1], [246.94, 15, 1],
    [196, 16, 1], [196, 17, 1], [220, 18, 1], [261.63, 19, 1], [329.63, 20, 2], [440, 22, 2],
    [392, 24, 1], [329.63, 25, 1], [293.66, 26, 1], [246.94, 27, 1], [220, 28, 4],
  ],
  victory: [
    [523.25, 0, 2], [659.25, 2, 2], [783.99, 4, 2], [1046.5, 6, 4],
    [783.99, 10, 2], [1046.5, 12, 4], [880, 16, 2], [1046.5, 18, 2], [1318.5, 20, 4],
    [1046.5, 24, 2], [783.99, 26, 2], [1046.5, 28, 4],
  ],
};
const BGM_MELODY: Array<[number, number, number]> = [
  [293.66, 0, 2], [440, 2, 2], [493.88, 4, 1], [440, 5, 1], [369.99, 6, 2],
  [329.63, 8, 2], [369.99, 10, 2], [440, 12, 4],
  [587.33, 16, 2], [493.88, 18, 2], [440, 20, 1], [369.99, 21, 1], [329.63, 22, 2],
  [293.66, 24, 2], [329.63, 26, 2], [293.66, 28, 4],
];
const BGM_BASS: Array<[number, number, number]> = [
  [146.83, 0, 8], [110, 8, 8], [98, 16, 8], [146.83, 24, 8],
];
const BGM_BEAT = 0.45;
const BGM_LOOP_MS = 32 * BGM_BEAT * 1000;

export function isBgmEnabled(): boolean {
  return bgmEnabled;
}

/** 第九輪：音樂是否真的在響（開關開＋計時器在跑＋AudioContext 已啟動）。
 * 開關記住「開啟」但瀏覽器擋自動播放時，這裡會是 false，介面要顯示「點一下啟用」。 */
export function isBgmPlaying(): boolean {
  return bgmEnabled && bgmTimer !== null && ctx !== null && ctx.state === 'running';
}

/**
 * 第九輪：使用者第一次點擊／按鍵時呼叫——啟動 AudioContext 並開始音樂。
 * 舊版進遊戲從沒呼叫 startBgm，開關顯示開啟卻完全無聲，要關再開才有聲。
 */
export async function unlockAudioAndBgm(): Promise<boolean> {
  const ac = getCtx();
  if (!ac) return false;
  try {
    if (ac.state === 'suspended') await ac.resume();
  } catch {
    return false;
  }
  if (bgmEnabled && ac.state === 'running') startBgm();
  return isBgmPlaying();
}

export function setBgmEnabled(v: boolean): void {
  bgmEnabled = v;
  try {
    localStorage.setItem(BGM_KEY, v ? '1' : '0');
  } catch {
    // 忽略
  }
  if (v) startBgm();
  else stopBgm();
}

function bgmNote(ac: AudioContext, dest: GainNode, freq: number, startBeat: number, beats: number, type: OscillatorType, vol: number): void {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const start = ac.currentTime + startBeat * BGM_BEAT;
  const dur = beats * BGM_BEAT;
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.06);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(start);
  osc.stop(start + dur + 0.05);
  bgmOscs.push(osc);
  osc.onended = () => {
    bgmOscs = bgmOscs.filter((o) => o !== osc);
  };
}

function scheduleBgmLoop(ac: AudioContext, dest: GainNode): void {
  const melody = bgmScene === 'map' ? BGM_MELODY : BGM_MELODIES[bgmScene];
  const wave: OscillatorType = bgmScene === 'battle' ? 'square' : 'triangle';
  const vol = bgmScene === 'battle' ? 0.32 : 0.5;
  for (const [freq, at, beats] of melody) bgmNote(ac, dest, freq, at, beats, wave, vol);
  for (const [freq, at, beats] of BGM_BASS) bgmNote(ac, dest, freq, at, beats, 'sine', 0.35);
}

export function startBgm(): void {
  if (!bgmEnabled || bgmTimer !== null) return;
  const ac = getCtx();
  if (!ac) return;
  if (ac.state !== 'running') {
    // 第九輪：自動播放被擋時不要先排音（ctx 時間凍結，音符會堆在一起），
    // 等 resume 成功（使用者點擊後 unlockAudioAndBgm 也會再呼叫）才真正開始。
    void ac.resume().then(() => {
      if (bgmEnabled && ac.state === 'running') startBgm();
    }).catch(() => undefined);
    return;
  }
  try {
    bgmGain = ac.createGain();
    bgmGain.gain.value = 0.07; // 總音量壓低，不蓋過點擊／戰鬥音效
    bgmGain.connect(ac.destination);
    scheduleBgmLoop(ac, bgmGain);
    bgmTimer = window.setInterval(() => {
      try {
        if (bgmGain) scheduleBgmLoop(ac, bgmGain);
      } catch {
        stopBgm();
      }
    }, BGM_LOOP_MS);
  } catch {
    stopBgm();
  }
}

export function stopBgm(): void {
  if (bgmTimer !== null) {
    window.clearInterval(bgmTimer);
    bgmTimer = null;
  }
  for (const osc of bgmOscs) {
    try {
      osc.stop();
    } catch {
      // 已停的忽略
    }
  }
  bgmOscs = [];
  if (bgmGain) {
    try {
      bgmGain.disconnect();
    } catch {
      // 忽略
    }
    bgmGain = null;
  }
}
