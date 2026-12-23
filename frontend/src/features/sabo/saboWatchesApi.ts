// What Sabo watches and what it found: backend/cardlot/routes/sabo_watches.py (issue 202).

import { getJson, patchJson, postJson } from "../../lib/apiClient";

export type Job = "sales" | "acquisitions" | "bookkeeping" | "operations";

/** Where a line's button goes, in the app's link shape (screen, and tab or books). */
export type WatchLink = Record<string, string>;

export interface Watch {
  key: string;
  job: Job;
  about: string;
  active: boolean;
  /** Null for a watch with no number. */
  number: number | null;
  number_words: string;
  number_min: number;
  number_max: number;
  bell: boolean;
  /** Can't be switched off: a card could sell twice without it. */
  always_on?: boolean;
  source: string;
  link: WatchLink;
}

export interface Suggestion {
  id: number;
  watch: string;
  job: Job;
  text: string;
  count: number;
  first_seen_at: string;
  link: WatchLink;
  /** False: "Not now" isn't offered. */
  can_put_off?: boolean;
}

export interface Suggestions {
  suggestions: Suggestion[];
  /** Null before Sabo's first look. */
  last_checked: string | null;
}

export const loadWatches = () => getJson<Watch[]>("/api/sabo/watches");

export const changeWatch = (key: string, change: Partial<Pick<Watch, "active" | "number" | "bell">>) =>
  patchJson<Watch>(`/api/sabo/watches/${encodeURIComponent(key)}`, change);

export const loadSuggestions = () => getJson<Suggestions>("/api/sabo/suggestions");

export const checkNow = () => postJson<Suggestions>("/api/sabo/suggestions/check", {});

export const notNow = (id: number) => postJson<Suggestions>(`/api/sabo/suggestions/${id}/not-now`, {});

export const JOB_NAMES: Record<Job, string> = {
  sales: "Sales",
  acquisitions: "Acquisitions",
  bookkeeping: "Bookkeeping",
  operations: "Operations",
};

/** A server link as the app's goTo takes it: Bookkeeping screens go under books, with no focus, and the Whatnot
 * stream is in Events now (#273), no longer in Inventory. */
export function appLink(link: WatchLink) {
  if (link.screen === "inventory" && link.tab === "whatnot") return { screen: "events", events: { tab: "whatnot" } };
  const { books, ...rest } = link;
  return books ? { ...rest, books: { tab: books, focus: null } } : rest;
}
