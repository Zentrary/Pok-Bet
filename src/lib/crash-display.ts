/**
 * Crash display math — one place for the numbers the board shows.
 *
 * Crash is settled by the server against its own clock (`tcg_crash_cashout`): the payout is
 * `floor(stake × round((1/(1−edge))^(step/10), 4))` where `step = floor(server elapsed / 100ms)`.
 * The browser cannot know that step in advance, so anything it shows before the server replies is
 * an ESTIMATE. What it can do — and what these helpers guarantee — is keep the estimate
 * self-consistent: the multiplier on the button, the amount under "cash out now" and the demo
 * payout all derive from the same two-decimal display, instead of one using the interpolated
 * animation value and another the rounded label.
 */

/** One multiplier step per 100 ms of server time (migration 20261130001200). */
export const CRASH_STEP_MS = 100;

/** The board counts up from 0.00, so the displayed value is multiplier − 1. */
export function displayFromMultiplier(multiplier: number): number {
  return Number.isFinite(multiplier) ? Math.max(0, multiplier - 1) : 0;
}

/** The exact two-decimal number the player sees, as a value (not a string). */
export function displayedSteps(display: number): number {
  return Number(Math.max(0, Number.isFinite(display) ? display : 0).toFixed(2));
}

/**
 * Estimate for "cash out now": the stake times the multiplier the player can actually read.
 * The server pays from its own clock step, so this is an estimate within one step of the
 * stake (≤ 1%); the settlement panel shows the paid amount once it arrives.
 */
export function cashOutEstimate(stake: number, multiplier: number): number {
  const s = Math.max(0, Math.floor(Number(stake) || 0));
  return Math.floor(s * (1 + displayedSteps(displayFromMultiplier(multiplier))));
}

/** Server payout for an exact fine step — mirrors `tcg_crash_cashout` rounding. */
export function payoutAtStep(stake: number, edgePercent: number, step: number): number {
  const s = Math.max(0, Math.floor(Number(stake) || 0));
  const edge = Math.min(50, Math.max(0.005, Number(edgePercent) || 0));
  const growth = 1 / (1 - edge / 100);
  const multiplier = Math.round(Math.pow(growth, Math.max(0, step) / 10) * 10000) / 10000;
  return Math.floor(s * multiplier);
}

/**
 * Chart y-coordinate (0 = top, 57 = baseline) on a LINEAR value axis.
 * The climb is exponential in time, so a linear axis shows the acceleration; a log axis
 * flattens it into a near-straight line.
 */
export function chartY(display: number, ceiling: number): number {
  const top = Math.max(1e-6, Number(ceiling) || 0);
  const d = Math.min(top, Math.max(0, Number(display) || 0));
  return 57 - (d / top) * 50;
}

/** Round a laid-out chart back into the 0–100 viewBox width. */
export function chartX(seconds: number, windowStart: number, windowSeconds: number): number {
  const span = Math.max(0.001, windowSeconds);
  return ((seconds - windowStart) / span) * 100;
}
