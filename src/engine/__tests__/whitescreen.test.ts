// 白屏回歸測試（2026-12-12 線上事故）：
// App.tsx 在 `if (!config || !playerEcon) return <Lobby/>` 提前 return 之後
// 不可再有任何 hook，否則大廳與遊戲兩次渲染 hooks 數量不同，
// React error #310 整棵樹卸載＝白屏。單元測試之前沒覆蓋開局渲染才漏掉。
import { describe, expect, it } from 'vitest';
// @ts-ignore 專案沒裝 @types/node，測試在 vitest 的 node 環境跑
import { readFileSync } from 'node:fs';
// @ts-ignore 同上
import { fileURLToPath } from 'node:url';
// @ts-ignore 同上
import { dirname, join } from 'node:path';
import { normalizeSave, type SaveData } from '../../utils/saveGame';

const here = dirname(fileURLToPath(import.meta.url));

describe('App hooks 順序（白屏回歸）', () => {
  it('提前 return 之後沒有任何 hook', () => {
    const src = readFileSync(join(here, '../../App.tsx'), 'utf8');
    const marker = 'if (!config || !playerEcon)';
    const idx = src.indexOf(marker);
    expect(idx).toBeGreaterThan(0);
    const after = src.slice(idx);
    const hookCalls = after.match(/\b(useEffect|useState|useMemo|useRef|useCallback)\s*\(/g) || [];
    expect(hookCalls).toEqual([]);
  });
});

describe('舊存檔補預設值', () => {
  it('缺新欄位的舊存檔 normalize 後不缺欄位', () => {
    const old = {
      version: 1,
      savedAt: 1,
      config: { roomCode: 'ABC123', mode: 'quick', maxPlayers: 3, fillWithAi: true, playerFaction: 'shu', mapPreset: 'standard_3k' },
      nodes: [{ id: 'chengdu', name: '成都', type: 'city', tier: 'capital', x: 1, y: 2, owner: 'shu', taxGold: 1, taxFood: 1 }],
      generals: [{ id: 'liubei', name: '劉備', faction: 'shu', primaryStat: 'mei', stats: { wu: 1, tong: 1, zhi: 1, zheng: 1, mei: 1 } }],
      economies: { shu: { faction: 'shu', name: '蜀漢', isPlayer: true } },
    } as unknown as SaveData;
    const fixed = normalizeSave(old);
    expect(fixed.nodes[0].buildings).toEqual({});
    expect(fixed.nodes[0].defensePreset.generalIds).toEqual([]);
    expect(fixed.nodes[0].garrisonTroops).toEqual({});
    expect(fixed.generals[0].tasks.duelsWon).toBe(0);
    expect(fixed.generals[0].cityId).toBeNull();
    expect(fixed.economies.shu.reputation).toBe(70);
    expect(fixed.economies.shu.troopPool).toEqual({});
    expect(fixed.config.difficulty).toBe('normal');
    expect(fixed.marches).toEqual([]);
    expect(fixed.relations).toEqual([]);
  });
});
