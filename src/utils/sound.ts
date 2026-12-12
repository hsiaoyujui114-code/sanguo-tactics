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
