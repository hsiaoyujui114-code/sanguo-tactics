// 第十一輪子任務 C 回歸測試：18 位繪製頭像＋畫面設定＋特效/手機 CSS。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GENERAL_SEEDS } from '../../data/generals';
import {
  GENERATED_PORTRAITS,
  GENERATED_PORTRAIT_IDS,
  GENERATED_PORTRAIT_NOTE,
  hasGeneratedPortrait,
} from '../../data/generatedPortraits';
import { SettingsPanel } from '../../components/SettingsPanel';
import {
  applyUiSettings,
  DEFAULT_UI_SETTINGS,
  loadUiSettings,
  normalizeUiSettings,
  saveUiSettings,
  UI_SETTINGS_STORAGE_KEY,
  type UiSettingsStorage,
} from '../../utils/uiSettings';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

// 無自由授權歷史圖像的 18 位（id 已核對 generals.ts）
const EXPECTED_18: Record<string, string> = {
  lejin: '樂進',
  lidian: '李典',
  chengyu: '程昱',
  haozhao: '郝昭',
  manchong: '滿寵',
  huangyueying: '黃月英',
  lingtong: '凌統',
  xusheng: '徐盛',
  chengpu: '程普',
  handang: '韓當',
  zhuhuan: '朱桓',
  huaxiong: '華雄',
  gaoshun: '高順',
  jiling: '紀靈',
  zhurong: '祝融',
  mengyou: '孟優',
  wutugu: '兀突骨',
  xuyou: '許攸',
};

describe('繪製頭像：18 位都有、data URL 合法、標示來源', () => {
  it('剛好 18 位，id 與姓名對得上 generals.ts', () => {
    expect(Object.keys(GENERATED_PORTRAITS).sort()).toEqual(Object.keys(EXPECTED_18).sort());
    expect([...GENERATED_PORTRAIT_IDS].sort()).toEqual(Object.keys(EXPECTED_18).sort());
    for (const [id, name] of Object.entries(EXPECTED_18)) {
      const seed = GENERAL_SEEDS.find((g) => g.id === id);
      expect(seed, id).toBeTruthy();
      expect(seed!.name).toBe(name);
      expect(hasGeneratedPortrait(id)).toBe(true);
    }
    expect(hasGeneratedPortrait('caocao')).toBe(false); // 有真實圖的不重複做
  });

  it('每張都是合法 SVG data URL，含姓名與來源標示，且 18 張互不相同', () => {
    expect(GENERATED_PORTRAIT_NOTE).toBe('本遊戲繪製頭像（無自由授權歷史圖像）');
    const urls = new Set<string>();
    for (const [id, name] of Object.entries(EXPECTED_18)) {
      const url = GENERATED_PORTRAITS[id];
      expect(url.startsWith('data:image/svg+xml;charset=utf-8,'), id).toBe(true);
      const svg = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length));
      expect(svg.startsWith('<svg'), id).toBe(true);
      expect(svg.endsWith('</svg>'), id).toBe(true);
      expect(svg).toContain(name);
      expect(svg).toContain(GENERATED_PORTRAIT_NOTE);
      // 不外連網路圖（只允許 SVG 命名空間宣告）
      expect(svg.replace('http://www.w3.org/2000/svg', '')).not.toContain('http');
      urls.add(url);
    }
    expect(urls.size).toBe(18);
  });

  it('18 位不在既有 74 張真實圖清單內（不蓋掉真實圖）', () => {
    const portraitsTs = readSrc('../../data/portraits.ts');
    for (const id of Object.keys(EXPECTED_18)) {
      expect(portraitsTs).not.toContain(`'${id}',`);
    }
  });

  it('GeneralAvatar 優先順序：真實圖 → 繪製頭像（標來源）→ 原 fallback', () => {
    const avatar = readSrc('../../components/GeneralAvatar.tsx');
    const realIdx = avatar.indexOf('hasPortrait(generalId)');
    const generatedIdx = avatar.indexOf('GENERATED_PORTRAITS[generalId]');
    const fallbackIdx = avatar.indexOf('viewBox="0 0 64 64"');
    expect(realIdx).toBeGreaterThan(-1);
    expect(generatedIdx).toBeGreaterThan(realIdx);
    expect(fallbackIdx).toBeGreaterThan(generatedIdx);
    expect(avatar).toContain('GENERATED_PORTRAIT_NOTE');
    expect(avatar).toContain('data-portrait-source="generated"');
    expect(avatar).toContain('aria-label={generatedLabel}');
  });
});

function fakeStorage(initial: Record<string, string> = {}): UiSettingsStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('uiSettings：預設與夾值防呆', () => {
  it('預設值：字體 1、速度 1、不跳過、自己打', () => {
    expect(DEFAULT_UI_SETTINGS).toEqual({
      fontScale: 1,
      battleSpeed: 1,
      skipAnimations: false,
      autoBattle: 'manual',
    });
    expect(loadUiSettings(fakeStorage())).toEqual(DEFAULT_UI_SETTINGS);
    expect(loadUiSettings(null)).toEqual(DEFAULT_UI_SETTINGS);
    expect(normalizeUiSettings(null)).toEqual(DEFAULT_UI_SETTINGS);
    expect(normalizeUiSettings('壞資料')).toEqual(DEFAULT_UI_SETTINGS);
  });

  it('超出範圍夾回合法值，接近的貼到最接近選項', () => {
    expect(normalizeUiSettings({ fontScale: 99 }).fontScale).toBe(1.3);
    expect(normalizeUiSettings({ fontScale: 0.1 }).fontScale).toBe(0.9);
    expect(normalizeUiSettings({ fontScale: 1.1 }).fontScale).toBe(1.15);
    expect(normalizeUiSettings({ fontScale: '很大' }).fontScale).toBe(1);
    expect(normalizeUiSettings({ battleSpeed: 99 }).battleSpeed).toBe(4);
    expect(normalizeUiSettings({ battleSpeed: 0 }).battleSpeed).toBe(1);
    expect(normalizeUiSettings({ battleSpeed: 3 }).battleSpeed).toBe(2); // 平手選較小
    expect(normalizeUiSettings({ battleSpeed: Number.NaN }).battleSpeed).toBe(1);
  });

  it('開關與自動戰鬥只接受合法值', () => {
    expect(normalizeUiSettings({ skipAnimations: true }).skipAnimations).toBe(true);
    expect(normalizeUiSettings({ skipAnimations: 'yes' }).skipAnimations).toBe(false);
    expect(normalizeUiSettings({ autoBattle: 'auto' }).autoBattle).toBe('auto');
    expect(normalizeUiSettings({ autoBattle: '全自動' }).autoBattle).toBe('manual');
  });

  it('存讀往返用 sanguo-ui-settings，壞 JSON 回預設，存失敗不丟錯', () => {
    const storage = fakeStorage();
    const saved = saveUiSettings(
      { fontScale: 1.3, battleSpeed: 4, skipAnimations: true, autoBattle: 'auto' },
      storage,
    );
    expect(saved).toEqual({ fontScale: 1.3, battleSpeed: 4, skipAnimations: true, autoBattle: 'auto' });
    expect(storage.data[UI_SETTINGS_STORAGE_KEY]).toBe(JSON.stringify(saved));
    expect(loadUiSettings(storage)).toEqual(saved);

    const corrupt = fakeStorage({ [UI_SETTINGS_STORAGE_KEY]: '{不是JSON' });
    expect(loadUiSettings(corrupt)).toEqual(DEFAULT_UI_SETTINGS);

    const throwing: UiSettingsStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadUiSettings(throwing)).toEqual(DEFAULT_UI_SETTINGS);
    expect(saveUiSettings({ fontScale: 0.9 }, throwing).fontScale).toBe(0.9);
  });

  it('applyUiSettings 設 CSS 變數與 data 屬性', () => {
    const vars: Record<string, string> = {};
    const root = {
      style: { setProperty: (k: string, v: string) => void (vars[k] = v) },
      dataset: {} as Record<string, string>,
    };
    const applied = applyUiSettings(
      { fontScale: 1.15, battleSpeed: 2, skipAnimations: true, autoBattle: 'auto' },
      root as unknown as HTMLElement,
    );
    expect(applied.fontScale).toBe(1.15);
    expect(vars['--font-scale']).toBe('1.15');
    expect(vars['--battle-speed']).toBe('2');
    expect(root.dataset).toEqual({
      fontScale: '1.15',
      battleSpeed: '2',
      skipAnimations: 'true',
      autoBattle: 'auto',
    });
  });
});

describe('SettingsPanel 與 CSS', () => {
  it('面板有四個設定，文字小學生看得懂', () => {
    const html = renderToStaticMarkup(
      React.createElement(SettingsPanel, {
        settings: DEFAULT_UI_SETTINGS,
        onChange: () => {},
        onClose: () => {},
      }),
    );
    for (const text of ['遊戲設定', '字體大小', '剛剛好', '戰鬥速度', '快 4 倍', '跳過動畫', '自動戰鬥', '我自己打', '電腦幫我打']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('aria-pressed="true"');
  });

  it('styles.css 有三種特效、字體倍率、減少動畫與手機觸控', () => {
    const css = readSrc('../../styles.css');
    for (const cls of ['.fx-combined', '.fx-stratagem', '.fx-breach']) {
      expect(css).toContain(cls);
    }
    expect(css).toContain('@keyframes fx-combined-shake');
    expect(css).toContain('@keyframes fx-stratagem-mist');
    expect(css).toContain('@keyframes fx-breach-crack');
    expect(css).toContain('calc(13px * var(--font-scale, 1))');
    expect(css).toContain("html[data-skip-animations='true']");
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('max-width: calc(100vw - 16px)');
  });
});
