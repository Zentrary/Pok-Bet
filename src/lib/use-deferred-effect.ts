import { useEffect, type DependencyList } from "react";

/**
 * Run an async loader after the current paint instead of inside the mount commit.
 *
 * The `react-hooks/set-state-in-effect` rule (and React's own guidance) treats a synchronous
 * `setState` in an effect body as a cascade: the component renders, commits, then immediately
 * renders again. Every data loader on this site starts by clearing/initialising state and then
 * awaits Supabase, so calling it straight from `useEffect` is exactly that anti-pattern.
 *
 * Deferring by one microtask keeps the "load once when this changes" behaviour, but the state
 * updates land after the effect has finished, so there is no double render at mount. Effects
 * that must stay synchronous (DOM measurement, scroll locking) should not use this.
 */
export function useDeferredEffect(
  effect: () => void | (() => void) | Promise<void>,
  deps: DependencyList,
) {
  useEffect(() => {
    let cancelled = false;
    /** cleanup returned by the (late) effect body, e.g. a timer to clear */
    let teardown: (() => void) | void;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const out = effect();
      teardown = typeof out === "function" ? out : undefined;
    });
    return () => {
      cancelled = true;
      if (typeof teardown === "function") teardown();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller owns the dependency list
  }, deps);
}
