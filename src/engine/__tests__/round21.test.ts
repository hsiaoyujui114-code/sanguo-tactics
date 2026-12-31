// 第二十一輪回歸：新手介紹自動跳/跳過記住/大廳重看、一鍵新手設定、
// 第一場引導提示條、難度說明數字與引擎一致。
// @ts-ignore
import { readFileSync } from 'node:fs';
// @ts-ignore
import { dirname, join } from 'node:path';
// @ts-ignore
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
import { describe, expect, it } from 'vitest';
import {
  BEGINNER_PRESET,
  DIFFICULTY_GUIDE,
  FIRST_GAME_GUIDE_STEPS,
  ONBOARDING_STEPS,
  markFirstGuideDone,
  markOnboardingSeen,
  shouldShowFirstGuide,
  shouldShowOnboarding,
  type OnboardingStorage,
} from '../../utils/onboarding';
import { difficultyParams } from '../../utils/round7';
import { HOW_TO_PLAY_SECTIONS } from '../../components/HowToPlayModal';

const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

function fakeStorage(): OnboardingStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
  };
}

describe('新手介紹', () => {
  it('第一次自動跳，跳過/看完記住後不再跳；引導條關了記住', () => {
    const storage = fakeStorage();
    expect(shouldShowOnboarding(storage)).toBe(true);
    markOnboardingSeen(storage);
    expect(shouldShowOnboarding(storage)).toBe(false);
    expect(shouldShowFirstGuide(storage)).toBe(true);
    markFirstGuideDone(storage);
    expect(shouldShowFirstGuide(storage)).toBe(false);
  });

  it('白話分步涵蓋目標/選將/派兵留守/戰場/快速遊玩/養成抽卡排行榜', () => {
    expect(ONBOARDING_STEPS.length).toBe(7);
    const all = ONBOARDING_STEPS.map((s) => `${s.title}${s.body}${s.tip}`).join('');
    for (const kw of ['統一中原', '選勢力', '武將', '一鍵派兵', '留 3 萬守城', '移動', '計謀', '單挑', '快速對戰', '打 AI', '抽卡', '排行榜', '養成']) {
      expect(all).toContain(kw);
    }
  });

  it('一鍵新手設定＝簡單 AI＋我軍等級追上最高', () => {
    expect(BEGINNER_PRESET.difficulty).toBe('easy');
    expect(BEGINNER_PRESET.armyLevelMode).toBe('catch_up');
  });

  it('難度說明數字與 difficultyParams 一致', () => {
    expect(DIFFICULTY_GUIDE.map((d) => d.id)).toEqual(['easy', 'normal', 'hard']);
    expect(difficultyParams('easy').aiTroopMult).toBe(0.7);
    expect(difficultyParams('easy').aiAttacksPlayer).toBe(false);
    expect(difficultyParams('easy').aiGeneralsPerAttack).toBe(1);
    expect(difficultyParams('normal').aiTroopMult).toBe(1);
    expect(difficultyParams('normal').aiGeneralsPerAttack).toBe(2);
    expect(difficultyParams('hard').aiTroopMult).toBe(1.3);
    expect(difficultyParams('hard').aiGeneralsPerAttack).toBe(3);
    expect(difficultyParams('hard').aiEncircles).toBe(true);
    expect(difficultyParams('hard').aiUsesSupplyCut).toBe(true);
    const text = DIFFICULTY_GUIDE.map((d) => d.desc).join('');
    for (const kw of ['0.7 倍', '1 倍', '1.3 倍', '不會主動打你的城', '圍攻', '斷糧']) {
      expect(text).toContain(kw);
    }
  });

  it('第一場引導一步步講點哪裡，大廳/App/怎麼玩都有接線，離線版號 v17', () => {
    expect(FIRST_GAME_GUIDE_STEPS.length).toBe(5);
    expect(FIRST_GAME_GUIDE_STEPS.join('')).toContain('我要進攻');
    const lobby = readSrc('../../components/Lobby.tsx');
    expect(lobby).toContain('shouldShowOnboarding');
    expect(lobby).toContain('🌱 新手介紹');
    expect(lobby).toContain('一鍵新手設定開始');
    expect(lobby).toContain('DIFFICULTY_GUIDE');
    const modal = readSrc('../../components/OnboardingModal.tsx');
    expect(modal).toContain('跳過介紹');
    expect(modal).toContain('快速對戰先打 AI');
    const app = readSrc('../../App.tsx');
    expect(app).toContain('first-guide-bar');
    expect(app).toContain('關閉引導');
    expect(HOW_TO_PLAY_SECTIONS[0].title).toContain('新手先這樣玩');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v17');
  });
});
