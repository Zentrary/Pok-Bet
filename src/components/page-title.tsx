"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { BRAND, formatPageTitle, pageTitleFor } from "@/lib/page-titles";

/**
 * Keeps the browser tab in step with the route and the selected language.
 *
 * Why a provider instead of a plain effect: some pages know the real name only after their own
 * data loads (a pack's title, a loot box's name, a member's username). Those pages call
 * `usePageTitle(name)`; the provider merges that override with the route table and publishes a
 * single `document.title`, so the two never fight over the tab.
 *
 * It also re-asserts the title through a MutationObserver: Next.js writes the (Thai, server
 * rendered) metadata title on client navigations, which would otherwise flip an English tab
 * back to Thai a moment after the route changed.
 */

const OverrideCtx = createContext<Dispatch<SetStateAction<string | null>>>(() => {});

export function PageTitleProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { lang } = useI18n();
  const [override, setOverride] = useState<string | null>(null);
  const desired = useRef(BRAND);

  const routeTitle = useMemo(() => pageTitleFor(pathname ?? "/", lang), [pathname, lang]);
  const title = useMemo(() => formatPageTitle(override ?? routeTitle), [override, routeTitle]);

  useEffect(() => {
    desired.current = title;
    if (document.title !== title) document.title = title;
  }, [title]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const head = document.head;
    if (!head) return;
    const observer = new MutationObserver(() => {
      if (document.title !== desired.current) document.title = desired.current;
    });
    observer.observe(head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  return <OverrideCtx.Provider value={setOverride}>{children}</OverrideCtx.Provider>;
}

/**
 * Give the current tab a real name ("TCGBet | Base Set Booster").
 * Cleared automatically on unmount, so the next route falls back to its table entry.
 */
export function usePageTitle(name: string | null | undefined) {
  const setOverride = useContext(OverrideCtx);
  const value = (name ?? "").trim();

  useEffect(() => {
    if (!value) return;
    setOverride(value);
    return () => setOverride((current) => (current === value ? null : current));
  }, [setOverride, value]);
}

/** Use inside a server-rendered page that already resolved its entity name. */
export function PageTitle({ name }: { name: string }) {
  usePageTitle(name);
  return null;
}
