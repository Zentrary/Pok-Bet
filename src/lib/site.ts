/**
 * One place that decides the site's public origin.
 *
 * CHANGED (Round 75): the domain was hard-coded as `https://tcg-bet.vercel.app` in the layout,
 * robots, the sitemap and the OG image. Moving to a real domain (tcgbet.com, tcgbet.xyz, …)
 * would therefore have shipped a sitemap full of the old host — the exact kind of mismatch that
 * makes Google treat the new domain as a duplicate. Set `NEXT_PUBLIC_SITE_URL` in Vercel and
 * every one of those files follows; with the variable unset the old host stays the default, so
 * nothing changes for the current deployment.
 */
const FALLBACK = "https://tcg-bet.vercel.app";

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || FALLBACK).replace(/\/+$/, "");

/** Host only, for places that print the bare domain (OG image, status page). */
export const SITE_HOST = SITE_URL.replace(/^https?:\/\//, "");
