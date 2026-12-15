// 戰場地形產生（純函式）：battleEngine 開戰與進攻選擇的防禦預估共用同一份，
// 確保進攻視窗算的守軍站位地形與進戰鬥後一致，防禦力數字對得起來。
import type { TerrainType } from '../types/game';

export function generateBattleTerrain(
  gridSize: 8 | 10,
  isSiege: boolean,
  theme: 'plain' | 'river' | 'mountain' | 'siege' = 'plain'
): TerrainType[][] {
  const grid: TerrainType[][] = Array.from({ length: gridSize }, () =>
    Array.from({ length: gridSize }, () => 'plain' as TerrainType)
  );

  if (isSiege) {
    // Column 6 is the city wall/gate line in 10x10 siege
    const wallCol = gridSize - 4;
    for (let y = 0; y < gridSize; y++) {
      grid[y][wallCol] = 'wall';
    }
    // Some tactical forests/mountains outside wall
    grid[1][2] = 'forest';
    grid[2][2] = 'forest';
    grid[gridSize - 2][3] = 'mountain';
    grid[gridSize - 3][3] = 'forest';
    grid[4][3] = 'plain';
    grid[5][3] = 'plain';
    return grid;
  }

  // 8x8 Field Battle terrain by theme
  if (theme === 'river') {
    for (let y = 0; y < gridSize; y++) {
      grid[y][3] = y === 2 || y === 5 ? 'plain' : 'water';
      grid[y][4] = y === 2 || y === 5 ? 'plain' : 'water';
    }
    grid[1][1] = 'forest';
    grid[6][6] = 'forest';
  } else if (theme === 'mountain') {
    const mts = [
      [2, 1], [2, 2], [3, 2], [5, 4], [5, 5], [4, 6], [1, 5], [6, 2],
    ];
    for (const [x, y] of mts) {
      if (y < gridSize && x < gridSize) grid[y][x] = 'mountain';
    }
    grid[3][4] = 'forest';
    grid[4][3] = 'forest';
  } else {
    // Balanced plain + forests + hills + pond
    const forests = [[2, 2], [2, 3], [5, 4], [5, 5], [3, 6]];
    const mountains = [[4, 1], [3, 4], [6, 2]];
    const waters = [[4, 5], [4, 6]];
    for (const [x, y] of forests) grid[y][x] = 'forest';
    for (const [x, y] of mountains) grid[y][x] = 'mountain';
    for (const [x, y] of waters) grid[y][x] = 'water';
  }
  return grid;
}
