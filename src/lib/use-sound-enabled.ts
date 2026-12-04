"use client";

import { useSyncExternalStore } from "react";
import { isSoundEnabled, subscribeSoundEnabled } from "@/lib/sound";

const serverSnapshot = () => true;

/** Both visible sound controls read the same persisted preference. */
export function useSoundEnabled() {
  return useSyncExternalStore(subscribeSoundEnabled, isSoundEnabled, serverSnapshot);
}
