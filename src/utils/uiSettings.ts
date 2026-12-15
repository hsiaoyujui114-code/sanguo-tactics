// 第十一輪：畫面設定（字體大小／戰鬥速度／跳過動畫／自動戰鬥）。
// 存在 localStorage，讀寫都防呆：壞資料、超出範圍的值一律夾回合法值，不會讓遊戲壞掉。
// 整合方式（App 負責）：開遊戲 loadUiSettings() → applyUiSettings(settings)；
// 設定改變時 saveUiSettings(next) + applyUiSettings(next)。

export interface UiSettings {
  /** 字體大小倍率：0.9 小一點／1 剛剛好／1.15 大一點／1.3 很大 */
  fontScale: 0.9 | 1 | 1.15 | 1.3;
  /** 戰鬥動畫速度：1 正常／2 快／4 很快 */
  battleSpeed: 1 | 2 | 4;
  /** true＝跳過動畫，直接看結果 */
  skipAnimations: boolean;
  /** manual＝我自己打／auto＝電腦幫我打 */
  autoBattle: 'manual' | 'auto';
}

export const UI_SETTINGS_STORAGE_KEY = 'sanguo-ui-settings';

export const DEFAULT_UI_SETTINGS: UiSettings = {
  fontScale: 1,
  battleSpeed: 1,
  skipAnimations: false,
  autoBattle: 'manual',
};

export const FONT_SCALE_OPTIONS: readonly UiSettings['fontScale'][] = [0.9, 1, 1.15, 1.3];
export const BATTLE_SPEED_OPTIONS: readonly UiSettings['battleSpeed'][] = [1, 2, 4];

/** 最小儲存介面（方便測試塞假的；平常就是 localStorage）。 */
export interface UiSettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): UiSettingsStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null; // 有些瀏覽器隱私模式連碰 localStorage 都會丟錯
  }
}

/** 把數字夾進範圍，再貼到最接近的合法選項（平手選較小的）。 */
function snapToOption<T extends number>(value: unknown, options: readonly T[], fallback: T): T {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(options[options.length - 1], Math.max(options[0], value));
  let best = options[0];
  for (const option of options) {
    if (Math.abs(option - clamped) < Math.abs(best - clamped)) best = option;
  }
  return best;
}

/** 任何輸入（壞 JSON 物件、舊版資料、手改的值）都整理成合法設定。 */
export function normalizeUiSettings(input: unknown): UiSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof UiSettings, unknown>>;
  return {
    fontScale: snapToOption(raw.fontScale, FONT_SCALE_OPTIONS, DEFAULT_UI_SETTINGS.fontScale),
    battleSpeed: snapToOption(raw.battleSpeed, BATTLE_SPEED_OPTIONS, DEFAULT_UI_SETTINGS.battleSpeed),
    skipAnimations: typeof raw.skipAnimations === 'boolean' ? raw.skipAnimations : DEFAULT_UI_SETTINGS.skipAnimations,
    autoBattle: raw.autoBattle === 'auto' ? 'auto' : 'manual',
  };
}

export function loadUiSettings(storage: UiSettingsStorage | null = defaultStorage()): UiSettings {
  if (!storage) return { ...DEFAULT_UI_SETTINGS };
  try {
    const text = storage.getItem(UI_SETTINGS_STORAGE_KEY);
    if (!text) return { ...DEFAULT_UI_SETTINGS };
    return normalizeUiSettings(JSON.parse(text));
  } catch {
    return { ...DEFAULT_UI_SETTINGS };
  }
}

/** 存檔並回傳整理過的合法設定（整合端拿回傳值更新畫面最安全）。 */
export function saveUiSettings(
  settings: Partial<UiSettings> | UiSettings,
  storage: UiSettingsStorage | null = defaultStorage(),
): UiSettings {
  const normalized = normalizeUiSettings(settings);
  if (storage) {
    try {
      storage.setItem(UI_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // 存不進去（容量滿／隱私模式）也不擋遊戲，設定先在這次有效
    }
  }
  return normalized;
}

/**
 * 把設定套到 <html> 上：CSS 變數 --font-scale／--battle-speed，
 * 加上 data-font-scale／data-battle-speed／data-skip-animations／data-auto-battle，
 * styles.css 靠這些調整字體與停用動畫。回傳整理過的合法設定。
 */
export function applyUiSettings(
  settings: Partial<UiSettings> | UiSettings,
  root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null,
): UiSettings {
  const normalized = normalizeUiSettings(settings);
  if (root) {
    root.style.setProperty('--font-scale', String(normalized.fontScale));
    root.style.setProperty('--battle-speed', String(normalized.battleSpeed));
    root.dataset.fontScale = String(normalized.fontScale);
    root.dataset.battleSpeed = String(normalized.battleSpeed);
    root.dataset.skipAnimations = normalized.skipAnimations ? 'true' : 'false';
    root.dataset.autoBattle = normalized.autoBattle;
  }
  return normalized;
}
