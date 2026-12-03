/**
 * Shared timing helpers for wheel/reel animation sounds.
 *
 * CSS transitions use cubic-bezier easing, so a fixed "tick every N ms" timer
 * drifts away from the segments that are actually passing the pointer. These
 * helpers evaluate the same easing curve as the visual transition and fire a
 * tick whenever a segment boundary crosses the pointer, then a stop callback
 * at the exact end of the animation.
 */

export type Easing = (t: number) => number;

/** CSS cubic-bezier(x1, y1, x2, y2): solve x(t) then return y(t). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const axis = (t: number, a: number, b: number) => {
    const mt = 1 - t;
    return 3 * mt * mt * t * a + 3 * mt * t * t * b + t * t * t;
  };
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let u = x;
    for (let i = 0; i < 20; i++) {
      const estimate = axis(u, x1, x2);
      if (Math.abs(estimate - x) < 1e-4) break;
      if (estimate < x) lo = u;
      else hi = u;
      u = (lo + hi) / 2;
    }
    return axis(u, y1, y2);
  };
}

/** Matches the wheel/roulette transition timing functions in the components. */
export const WHEEL_EASE = cubicBezier(0.12, 0.75, 0.06, 1);
export const ROULETTE_EASE = cubicBezier(0.12, 0.72, 0.06, 1);
export const REEL_EASE = cubicBezier(0.12, 0.86, 0.14, 1);

/**
 * Run a tick callback whenever `positionAt(t)` crosses an integer boundary.
 * The stop callback fires once at durationMs. Returns a cleanup function.
 */
export function spinTicker({
  durationMs,
  positionAt,
  onTick,
  onStop,
  ticks = true,
}: {
  durationMs: number;
  positionAt: (progress: number) => number;
  onTick: () => void;
  onStop: () => void;
  ticks?: boolean;
}): () => void {
  if (typeof window === "undefined") return () => {};
  let raf = 0;
  let stopped = false;
  let lastIndex: number | null = null;
  const started = performance.now();

  if (ticks) {
    const frame = (now: number) => {
      if (stopped) return;
      const t = Math.min(1, (now - started) / durationMs);
      const index = Math.floor(positionAt(t));
      if (lastIndex === null) {
        lastIndex = index;
      } else if (index !== lastIndex) {
        lastIndex = index;
        onTick();
      }
      if (t < 1) raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);
  }

  const timer = window.setTimeout(() => {
    if (stopped) return;
    // Latch first so a late animation frame cannot emit a notch tick after the
    // physical stop sound (and so the stop callback can never fire twice).
    stopped = true;
    if (raf) window.cancelAnimationFrame(raf);
    onStop();
  }, durationMs);

  return () => {
    stopped = true;
    if (raf) window.cancelAnimationFrame(raf);
    window.clearTimeout(timer);
  };
}
