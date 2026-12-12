import { signedOAuthQuery } from "@duckbot/data";

/**
 * The signed OAuth query of the current page (M7 sign-in and consent). It reads the raw query,
 * because the router's search object keeps one value per key and drops repeated `ba_param` keys.
 */
export function pageOAuthQuery(fallback: Record<string, string | undefined>): string | undefined {
  const live = (globalThis as { location?: { search?: string } }).location?.search;
  if (live) return signedOAuthQuery(live);
  const entries = Object.entries(fallback).filter((e): e is [string, string] => e[1] !== undefined);
  return signedOAuthQuery(new URLSearchParams(entries).toString());
}
