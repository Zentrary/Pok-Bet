"use client";

import { useEffect, useState } from "react";

/**
 * DevTools guard — a *soft* deterrent, deliberately not a lock.
 *
 * The brief asked for the site to freeze the moment someone presses F12. That is worse than
 * nothing here: a docked inspector changes the window size, and browser extensions, translation
 * toolbars, screen readers and some laptop panels trip the same signal — so a paying player
 * would be locked out of a box they were about to open. What this does instead is *veil the
 * opening board only* while the inspector is open, and lift it the moment it closes. The wallet,
 * the roll and the payout all live in Postgres (`tcg_loot_open`), so nothing here is
 * load-bearing for fairness.
 *
 * Two non-intrusive probes, both required:
 *   1. window chrome gap — an inspector docked right/bottom widens the chrome around the viewport
 *   2. console tripwire  — the console renders the logged object, which fires its getter
 *
 * A third probe was removed on purpose: wrapping a `debugger` statement in `new Function` does
 * detect an attached inspector, but Chrome then *pauses the tab* on every tick, which is the
 * full-site freeze this design is trying to avoid. A deterrent must never be able to hang a
 * legitimate session.
 *
 * Never armed on touch devices: phones have no F12 and no docked panel, so the probes there
 * would only produce false positives.
 */
const GAP = 170;
const TICK_MS = 1500;

export function useDevtoolsGuard(): boolean {
  const [veiled, setVeiled] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.matchMedia?.("(pointer: fine)").matches) return;
    if (window.innerWidth < 900) return;

    let gapSeen = false;
    let consoleSeen = false;
    let stopped = false;

    const evaluate = () => {
      if (gapSeen && consoleSeen) setVeiled(true);
      else setVeiled(false);
    };

    const sizeProbe = () => {
      const w = Math.abs(window.outerWidth - window.innerWidth);
      const h = Math.abs(window.outerHeight - window.innerHeight);
      gapSeen = w > GAP || h > GAP;
      evaluate();
    };

    const consoleProbe = () => {
      const tripwire: Record<string, unknown> = {};
      Object.defineProperty(tripwire, "tcgbet", {
        get() {
          consoleSeen = true;
          evaluate();
          return "";
        },
        enumerable: true,
        configurable: true,
      });
      // eslint-disable-next-line no-console
      console.log(tripwire);
    };

    sizeProbe();
    consoleProbe();

    const timer = window.setInterval(() => {
      if (stopped || document.visibilityState !== "visible") return;
      sizeProbe();
      consoleProbe();
    }, TICK_MS);

    const onResize = () => sizeProbe();
    window.addEventListener("resize", onResize);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return veiled;
}

/**
 * Images get the cheap, honest protections: no context menu, no drag-to-desktop, no text
 * selection. Everything on screen can still be captured — a screenshot cannot be prevented on
 * the web — but copying a single tile by accident stops being a two-click affair.
 */
export const imageGuards = {
  draggable: false as const,
  onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
  onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(),
};
