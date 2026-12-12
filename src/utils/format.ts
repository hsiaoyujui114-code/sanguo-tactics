// 第五輪：兵力以「萬」為單位。
// 換算方式：內部數值全部 ×10（原本 2,000 兵 → 現在 20,000 兵 = 2萬），
// 傷害公式同步補償（見 combat.ts 的 ×1.8），所以一仗打幾回合不變，
// 只是數字從「幾千」變成「幾萬」。顯示一律用 formatTroops，不要直接印 raw 數字。
export const TROOP_SCALE = 10;

/** 兵力顯示：一律以萬為單位，2萬、2.3萬、0.5萬（5,000 兵）。 */
export function formatTroops(n: number): string {
  const v = n / 10000;
  const s = v >= 10 ? String(Math.round(v)) : String(Math.round(v * 100) / 100);
  return `${s}萬`;
}

/** 兵力＋單位字尾，例如「2.3萬兵」。 */
export function formatTroopsWithUnit(n: number): string {
  return `${formatTroops(n)}兵`;
}

/** 傷害／傷亡顯示：同樣以萬計（例如戰報「殲敵 1.2萬」）。 */
export function formatTroopLoss(n: number): string {
  return formatTroops(n);
}
