/** Display coordinates for the aquarium; these do not decide catches or payouts. */
export const AQUARIUM_WIDTH = 960;
export const AQUARIUM_HEIGHT = 540;
export const AQUARIUM_CANNON_Y = AQUARIUM_HEIGHT * 0.93;

export type AquariumPoint = { x: number; y: number };
export type AquariumSize = { width: number; height: number };

type AquariumBounds = AquariumSize & { left: number; top: number };
type VisibleFish = AquariumPoint & { caught?: boolean };

/** Convert a pointer position into the aquarium's normalized coordinate space. */
export function aquariumPointFromPointer(pointer: AquariumPoint, bounds: AquariumBounds): AquariumPoint {
  return {
    x: ((pointer.x - bounds.left) / bounds.width) * AQUARIUM_WIDTH,
    y: ((pointer.y - bounds.top) / bounds.height) * AQUARIUM_HEIGHT,
  };
}

/** Aim in screen space, since the aquarium need not have the same aspect ratio as its coordinates. */
export function aquariumCannonAngle(aim: AquariumPoint, size: AquariumSize): number {
  const x = ((aim.x - AQUARIUM_WIDTH / 2) / AQUARIUM_WIDTH) * size.width;
  const y = ((aim.y - AQUARIUM_CANNON_Y) / AQUARIUM_HEIGHT) * size.height;
  return (Math.atan2(y, x) * 180) / Math.PI + 90;
}

/** Select the closest visible fish in screen pixels, excluding already caught or offscreen fish. */
export function nearestAquariumFish<T extends VisibleFish>(fish: readonly T[], aim: AquariumPoint, size: AquariumSize): T | null {
  let closest: T | null = null;
  let minDistance = Infinity;
  for (const candidate of fish) {
    if (candidate.caught || !(candidate.x >= 0 && candidate.x <= AQUARIUM_WIDTH && candidate.y >= 0 && candidate.y <= AQUARIUM_HEIGHT)) continue;
    const dx = ((candidate.x - aim.x) / AQUARIUM_WIDTH) * size.width;
    const dy = ((candidate.y - aim.y) / AQUARIUM_HEIGHT) * size.height;
    const distance = dx * dx + dy * dy;
    if (distance < minDistance) {
      closest = candidate;
      minDistance = distance;
    }
  }
  return closest;
}
