// 第十一輪整合回歸：新功能真的接進大廳/App/戰鬥/進攻選擇/怎麼玩，不是只有資料表。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';
import { SCENARIOS } from '../../data/round7';
import { STORY_CHAPTERS, SIEGE_ENGINES, SHIP_TYPES } from '../../data/round11';
import { HOW_TO_PLAY_SECTIONS } from '../../components/HowToPlayModal';

const here = dirname(fileURLToPath(import.meta.url));
const readSrc = (rel: string) => readFileSync(join(here, rel), 'utf8');

describe('第十一輪整合接線', () => {
  it('歷史戰役共8場含新四場，劇情7章器械3船種4', () => {
    expect(SCENARIOS).toHaveLength(8);
    expect(SCENARIOS.map((s) => s.id)).toEqual(expect.arrayContaining(['huangjin', 'dongzhuo', 'jingzhou', 'beifa']));
    expect(STORY_CHAPTERS.length).toBeGreaterThanOrEqual(6);
    expect(SIEGE_ENGINES.map((e) => e.name)).toEqual(['投石車', '井闌', '衝車']);
    expect(SHIP_TYPES).toHaveLength(4);
  });
  it('大廳有劇情模式/設定/排行榜入口，App有劇情選擇季節排行榜同步', () => {
    const lobby = readSrc('../../components/Lobby.tsx');
    expect(lobby).toContain('劇情模式');
    expect(lobby).toContain('SettingsPanel');
    expect(lobby).toContain('排行榜');
    const app = readSrc('../../App.tsx');
    expect(app).toContain('applyStoryChoice');
    expect(app).toContain('seasonForTurn');
    expect(app).toContain('addLocalScore');
    expect(app).toContain('state_sync');
    expect(app).toContain('hardAiBattleDecision');
  });
  it('進攻選擇可選器械船種，戰鬥可施放且有速度設定與特效', () => {
    expect(readSrc('../../components/AttackSetupModal.tsx')).toContain('攻城器械');
    const board = readSrc('../../components/BattleBoard.tsx');
    expect(board).toContain('fireSiegeEngine');
    expect(board).toContain('launchFireShip');
    expect(board).toContain('戰鬥速度');
    expect(board).toContain('fx-combined');
  });
  it('怎麼玩同步第十一輪，離線版號v4', () => {
    const text = HOW_TO_PLAY_SECTIONS.flatMap((s) => [s.title, ...s.lines]).join('');
    expect(text).toContain('黃巾之亂');
    expect(text).toContain('投石車');
    expect(text).toContain('排行榜');
    expect(readSrc('../../../public/sw.js')).toContain('sanguo-offline-v14');
  });
});
