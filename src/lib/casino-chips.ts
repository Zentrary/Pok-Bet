/**
 * Chip ladders for the points casino boards.
 *
 * Admins can lower a game's minimum to 1 point, so the classic 10/25/50-only
 * ladder must grow a fine-denomination rung instead of leaving the player
 * unable to place a legal minimum bet. The configured minimum itself is always
 * available, and values above the table maximum are never offered.
 */
export function casinoChips(
  minStake: number,
  maxStake: number,
  standard: readonly number[],
  fine: readonly number[],
): number[] {
  const min = Math.max(1, Math.floor(minStake));
  const max = Math.max(min, Math.floor(maxStake));
  const base = min < 10 ? fine : standard;
  const chips = new Set<number>();
  for (const value of [...base, min]) {
    if (value >= min && value <= max) chips.add(value);
  }
  if (chips.size === 0) chips.add(min);
  return [...chips].sort((a, b) => a - b);
}
